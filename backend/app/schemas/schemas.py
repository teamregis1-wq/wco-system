"""Pydantic schemas — the shapes of data going in and out of the API.

Separating these from the ORM models lets the API contract evolve
independently from the database, and keeps internal columns (like hashed
passwords) out of responses.

Input schemas are strict (they are the first line of data validation);
output schemas are deliberately lenient so that a legacy row in the database
can never turn a list endpoint into a 500.
"""
from datetime import date, datetime, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.core.constants import DATA_SOURCES, ESTABLISHMENT_TYPES, MAX_WEEKLY_LITERS, ROLES

RoleLiteral = Literal["admin", "researcher", "viewer", "collector"]
DataSourceLiteral = Literal["synthetic", "observed", "unspecified"]
EstablishmentTypeLiteral = Literal["restaurant", "fast_food", "fried_food"]
# How a WCO quantity (L/week) is chosen for an establishment (Collector Finder / trips).
WcoBasisLiteral = Literal["latest_week", "avg_4_weeks", "forecast_next_week"]
CostMetricLiteral = Literal["distance", "duration"]

assert set(RoleLiteral.__args__) == set(ROLES)  # keep constants and literals in sync
assert set(DataSourceLiteral.__args__) == set(DATA_SOURCES)
assert set(EstablishmentTypeLiteral.__args__) == set(ESTABLISHMENT_TYPES)


def _check_study_area(lat: float | None, lng: float | None) -> None:
    """Reject coordinates outside the configured Batangas study area."""
    from app.core.config import settings
    if lat is None or lng is None:
        return
    in_box = (settings.study_area_lat_min <= lat <= settings.study_area_lat_max and
              settings.study_area_lng_min <= lng <= settings.study_area_lng_max)
    if not in_box:
        swapped = (settings.study_area_lat_min <= lng <= settings.study_area_lat_max and
                   settings.study_area_lng_min <= lat <= settings.study_area_lng_max)
        if swapped:
            raise ValueError(
                f"coordinates ({lat}, {lng}) look swapped — latitude must come first")
        raise ValueError(f"coordinates ({lat}, {lng}) are outside the Batangas study area")


def _current_type(v):
    """Map a former establishment type value (e.g. "food_manufacturer") to its current name."""
    from app.core.constants import LEGACY_ESTABLISHMENT_TYPES
    if isinstance(v, str):
        return LEGACY_ESTABLISHMENT_TYPES.get(v.strip().lower(), v)
    return v


def _not_in_future(d: date | None) -> date | None:
    # One day of slack covers timezone differences between client and server.
    if d is not None and d > date.today() + timedelta(days=1):
        raise ValueError(f"{d} is in the future; weekly totals can only be recorded for past weeks")
    return d


def _week_starts_monday(d: date | None) -> date | None:
    # Collection weeks run Monday–Sunday. A week starting on any other day would
    # sit between two regular weeks and break the 7-day series the forecaster reads.
    if d is not None and d.weekday() != 0:
        monday = d - timedelta(days=d.weekday())
        raise ValueError(
            f"{d} is a {d.strftime('%A')}; collection weeks run Monday to Sunday, "
            f"so week_date must be a Monday (the week containing {d} starts {monday})")
    return d


# --- Auth -------------------------------------------------------------------

class UserCreate(BaseModel):
    """Public self-registration. Always creates a viewer account."""
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=255)
    password: str = Field(min_length=8, max_length=128)
    # Accepted for backward compatibility with older clients; anything other
    # than "viewer" is rejected by the endpoint (no self-assigned privileges).
    role: str = "viewer"


class AdminUserCreate(BaseModel):
    """Admin-only user creation; may assign any role."""
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=255)
    password: str = Field(min_length=8, max_length=128)
    role: RoleLiteral = "viewer"


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str        # plain str — EmailStr rejects .local TLDs used in dev seeds
    full_name: str
    role: str
    created_at: datetime


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut | None = None  # returned by /auth/login to save a /auth/me round-trip


# --- Establishments ---------------------------------------------------------

class EstablishmentCreate(BaseModel):
    # Constraints mirror the CSV importer's client-side validation so bad data
    # cannot enter through a direct API call either.
    wco_code: str = Field(min_length=1, max_length=20)
    name: str = Field(min_length=1, max_length=200)
    type: EstablishmentTypeLiteral
    address: str | None = Field(default=None, max_length=500)
    barangay: str | None = Field(default=None, max_length=120)
    latitude: float = Field(ge=-90.0, le=90.0, allow_inf_nan=False)
    longitude: float = Field(ge=-180.0, le=180.0, allow_inf_nan=False)
    business_hours: str | None = Field(default=None, max_length=120)
    seating_capacity: int | None = Field(default=None, ge=0, le=100_000)
    contact_info: str | None = Field(default=None, max_length=255)
    # Default False: consent must be explicitly recorded, never assumed.
    consent_given: bool = False
    data_source: DataSourceLiteral | None = None

    @field_validator("type", mode="before")
    @classmethod
    def _legacy_type(cls, v):
        return _current_type(v)

    @field_validator("wco_code", "name")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("must not be blank")
        return v

    @model_validator(mode="after")
    def _study_area(self):
        _check_study_area(self.latitude, self.longitude)
        return self


class EstablishmentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    type: EstablishmentTypeLiteral | None = None
    address: str | None = Field(default=None, max_length=500)
    barangay: str | None = Field(default=None, max_length=120)
    latitude: float | None = Field(default=None, ge=-90.0, le=90.0, allow_inf_nan=False)
    longitude: float | None = Field(default=None, ge=-180.0, le=180.0, allow_inf_nan=False)
    business_hours: str | None = Field(default=None, max_length=120)
    seating_capacity: int | None = Field(default=None, ge=0, le=100_000)
    contact_info: str | None = Field(default=None, max_length=255)
    consent_given: bool | None = None
    is_active: bool | None = None
    data_source: DataSourceLiteral | None = None

    @field_validator("type", mode="before")
    @classmethod
    def _legacy_type(cls, v):
        return _current_type(v)

    @model_validator(mode="after")
    def _study_area(self):
        # Partial updates are re-checked against the merged row in the router.
        if self.latitude is not None and self.longitude is not None:
            _check_study_area(self.latitude, self.longitude)
        return self


class EstablishmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    wco_code: str
    name: str
    type: str
    address: str | None = None
    barangay: str | None = None
    latitude: float
    longitude: float
    business_hours: str | None = None
    seating_capacity: int | None = None
    contact_info: str | None = None
    consent_given: bool = False
    data_source: str = "unspecified"
    is_active: bool
    created_at: datetime


# --- WCO records ------------------------------------------------------------

class WCORecordCreate(BaseModel):
    establishment_id: int = Field(gt=0)
    week_date: date
    week_end_date: date | None = None
    # A negative weekly volume is always a data-entry error; the 10,000 L ceiling
    # matches the importer and catches unit mix-ups (e.g. millilitres).
    # allow_inf_nan=False rejects NaN / Infinity, which Python's JSON parser accepts.
    quantity_liters: float = Field(ge=0.0, le=MAX_WEEKLY_LITERS, allow_inf_nan=False)
    notes: str | None = Field(default=None, max_length=500)
    data_source: DataSourceLiteral | None = None

    # Only the week's START must not be in the future: the current, in-progress
    # week may be recorded even though its end date is still ahead.
    @field_validator("week_date")
    @classmethod
    def _not_future(cls, v: date | None) -> date | None:
        return _week_starts_monday(_not_in_future(v))

    @model_validator(mode="after")
    def _end_after_start(self):
        if self.week_end_date is not None:
            if self.week_end_date < self.week_date:
                raise ValueError("week_end_date must be on or after week_date")
            if (self.week_end_date - self.week_date).days > 13:
                raise ValueError("week_end_date must be within the same week as week_date")
        return self


class WCORecordUpdate(BaseModel):
    week_date: date | None = None
    week_end_date: date | None = None
    quantity_liters: float | None = Field(
        default=None, ge=0.0, le=MAX_WEEKLY_LITERS, allow_inf_nan=False)
    notes: str | None = Field(default=None, max_length=500)
    data_source: DataSourceLiteral | None = None

    # Only the week's START must not be in the future: the current, in-progress
    # week may be recorded even though its end date is still ahead.
    @field_validator("week_date")
    @classmethod
    def _not_future(cls, v: date | None) -> date | None:
        return _week_starts_monday(_not_in_future(v))

    @field_validator("quantity_liters")
    @classmethod
    def _qty_not_null(cls, v):
        # Explicit null would violate the NOT NULL column; treat as an error.
        if v is None:
            raise ValueError("quantity_liters cannot be null")
        return v


class WCORecordOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    establishment_id: int
    week_date: date
    week_end_date: date | None = None
    quantity_liters: float
    notes: str | None = None
    data_source: str = "unspecified"
    created_at: datetime
    updated_at: datetime | None = None


class QualityTestCreate(BaseModel):
    establishment_id: int = Field(gt=0)
    sample_date: date
    ffa_pct: float = Field(ge=0.0, le=100.0, allow_inf_nan=False)
    viscosity_cp: float = Field(gt=0.0, le=10_000.0, allow_inf_nan=False)
    density_gml: float = Field(gt=0.0, le=5.0, allow_inf_nan=False)

    @field_validator("sample_date")
    @classmethod
    def _not_future(cls, v: date) -> date:
        return _not_in_future(v)


class QualityTestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    establishment_id: int
    sample_date: date
    ffa_pct: float
    viscosity_cp: float
    density_gml: float
    created_at: datetime


# --- Simulation runs --------------------------------------------------------

class SimulationRunCreate(BaseModel):
    temperature_c: float
    molar_ratio: float
    catalyst_loading_pct: float
    yield_pct: float
    conversion_efficiency: float | None = None
    notes: str | None = None


class SimulationRunOut(SimulationRunCreate):
    model_config = ConfigDict(from_attributes=True)
    id: int


# --- Audit log --------------------------------------------------------------

class AuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    user_email: str
    action: str
    resource_type: str
    resource_id: int | None
    details: str | None
    created_at: datetime


# --- Forecast ---------------------------------------------------------------

class ForecastPoint(BaseModel):
    week_date: date
    predicted_liters: float


class ForecastResponse(BaseModel):
    model_config = ConfigDict(protected_namespaces=())
    establishment_id: int
    model_version: str
    points: list[ForecastPoint]
    # The last observed week the recursive forecast starts from. If this is far
    # in the past, the "forecast" weeks may also be in the past.
    forecast_origin: date | None = None
    horizon_weeks: int | None = None
    trained_at: datetime | None = None
    warnings: list[str] = []


# --- GIS / hotspots ---------------------------------------------------------

class HotspotOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    establishment_id: int
    score: float
    category: str
    latitude: float
    longitude: float


# --- Weekly aggregates -------------------------------------------------------

class WeeklyTotalOut(BaseModel):
    week_date: str
    total_liters: float
    count: int


# --- Route optimization ------------------------------------------------------

class CollectionRouteRequest(BaseModel):
    depot_lat: float = Field(ge=-90.0, le=90.0, allow_inf_nan=False)
    depot_lng: float = Field(ge=-180.0, le=180.0, allow_inf_nan=False)
    depot_name: str = Field(default="Collection Depot", max_length=255)
    # Above OSRM_MAX_TABLE_POINTS the route falls back to straight-line distances
    # (with a warning); this cap only guards against abusive requests.
    establishment_ids: list[int] = Field(max_length=1000)
    # Optional (Collector Finder "build trip"); omitted = the original behaviour.
    # Volume per stop: None = all-time average weekly WCO (original behaviour),
    # otherwise the same basis the Collector Finder ranks with.
    wco_basis: WcoBasisLiteral | None = None
    # Stops are added in nearest-neighbour order only while the running total of
    # their volumes stays within this capacity; the rest are returned as unassigned.
    vehicle_capacity_liters: float | None = Field(default=None, gt=0.0, le=100_000.0,
                                                  allow_inf_nan=False)


class RouteStop(BaseModel):
    stop_number: int
    establishment_id: int
    name: str
    wco_code: str
    barangay: str | None
    # All-time average weekly WCO (always present, for existing clients and saved routes).
    avg_liters: float
    lat: float
    lng: float
    leg_distance_km: float
    cumulative_distance_km: float
    # 'road' (OSRM) or 'straight_line' (haversine estimate for this leg).
    leg_distance_basis: str = "road"
    # Set when the request gave wco_basis: the volume used for this stop and capacity.
    wco_liters: float | None = None
    wco_basis_used: WcoBasisLiteral | None = None
    cumulative_liters: float | None = None
    flags: list[str] = []


class UnassignedStop(BaseModel):
    establishment_id: int
    name: str
    wco_liters: float
    reason: str


class CollectionRouteResponse(BaseModel):
    depot_lat: float
    depot_lng: float
    depot_name: str
    stops: list[RouteStop]
    total_distance_km: float
    total_establishments: int
    estimated_duration_min: float
    total_wco_liters: float


# --- WCO summary / completeness / monthly -----------------------------------

class WCOSummaryOut(BaseModel):
    month_total_liters: float
    ytd_total_liters: float
    current_month: int
    current_year: int
    last_updated: str | None
    # Record counts by provenance, e.g. {"synthetic": 6240}.
    data_source_counts: dict[str, int] = {}


class MonthlyTotalOut(BaseModel):
    year: int
    month: int
    total_liters: float
    record_count: int


class WCOCompletenessOut(BaseModel):
    establishment_id: int
    weeks_with_data: int
    expected_weeks: int
    completeness_pct: float
    first_record_date: str | None
    last_record_date: str | None


# --- Aggregate forecast ------------------------------------------------------

class AggregateForecastPoint(BaseModel):
    week_date: str
    total_predicted_liters: float
    establishment_count: int


# --- Route with metadata -----------------------------------------------------

class CollectionRouteResponseV2(CollectionRouteResponse):
    model_config = ConfigDict(protected_namespaces=())
    algorithm: str
    computation_time_ms: float
    geometry: list[list[float]] | None = None   # [[lat, lng], ...] road path
    # 'road' | 'straight_line' | 'mixed' — what the distances are based on.
    distance_basis: str = "road"
    # Nearest-neighbour ordering is a heuristic: it is NOT guaranteed optimal.
    is_heuristic: bool = True
    warnings: list[str] = []
    # What total_wco_liters / capacity use: "all_time_average" or the requested basis.
    wco_basis: str = "all_time_average"
    model_version: str | None = None
    vehicle_capacity_liters: float | None = None
    capacity_used_pct: float | None = None
    unassigned: list[UnassignedStop] = []
    # GeoJSON Feature (LineString, [lng, lat]) of the whole road tour, depot → stops →
    # depot (OSRM overview=full, geometries=geojson); None when OSRM gave no geometry.
    geometry_geojson: dict | None = None


# --- Point-to-point route options (Fastest / Shortest) -----------------------

RouteModeLiteral = Literal["fastest", "shortest", "both"]


class GeoJSONLineString(BaseModel):
    type: Literal["LineString"] = "LineString"
    coordinates: list[list[float]]          # [[lng, lat], ...]


class RouteStepOut(BaseModel):
    """One turn-by-turn maneuver from OSRM (steps=true)."""
    type: str                                # depart | turn | new name | roundabout | arrive | ...
    modifier: str | None = None              # left | right | slight left | straight | uturn | ...
    name: str = ""                           # street name ("" = unnamed road)
    ref: str | None = None
    distance_m: float
    duration_s: float
    location: dict[str, float]               # {"lat": .., "lng": ..} of the maneuver
    bearing_after: int | None = None
    exit: int | None = None


class RouteOptionOut(BaseModel):
    geometry: GeoJSONLineString
    distance_km: float
    duration_min: float
    steps: list[RouteStepOut] = []
    # Which OSRM server produced it: "fastest" (car) or "shortest" (car-shortest).
    server: Literal["fastest", "shortest"] = "fastest"


class SnappedPoint(BaseModel):
    lat: float
    lng: float
    distance_m: float | None = None          # from the input point to the road
    name: str = ""                           # street at the snapped point


class RouteConnectors(BaseModel):
    """Dashed pin ↔ road links (only when the pin is > ROUTE_CONNECTOR_MIN_M from the road)."""
    origin: GeoJSONLineString | None = None
    destination: GeoJSONLineString | None = None


class PointToPointRoutesResponse(BaseModel):
    """POST /routes/compute with ``mode``. The first block repeats the original
    response fields (for the primary route) so existing clients keep working."""
    source_id: int | None
    target_id: int
    origin: dict
    algorithm: str
    distance_basis: Literal["road", "straight_line"]
    total_distance_m: float
    estimated_travel_min: float
    geometry: list[list[float]] | None = None          # [[lat, lng], ...] primary route
    geometry_geojson: dict | None = None

    mode: RouteModeLiteral
    # "osrm" = road routes below; "unavailable" = no road route could be computed
    # (nothing is drawn; distances above are straight-line estimates).
    routing_source: Literal["osrm", "unavailable"]
    routes: dict[Literal["fastest", "shortest"], RouteOptionOut] = {}
    primary: Literal["fastest", "shortest"] | None = None
    # mode="both": True when the fastest and shortest routes are the same path.
    identical: bool = False
    # "exact" = distance-weighted server; "approximate" = shortest of the fastest
    # server's alternatives; None when shortest was not requested.
    shortest_method: Literal["exact", "approximate"] | None = None
    snapped_origin: SnappedPoint | None = None
    snapped_destination: SnappedPoint | None = None
    connectors: RouteConnectors = RouteConnectors()
    warnings: list[str] = []
    cached: bool = False


# --- Collector Finder ---------------------------------------------------------

def _collector_settings():
    from app.core.config import settings
    return settings


class CollectorRankingRequest(BaseModel):
    """Rank establishments around a collector's position by WCO volume and travel cost.

    Unknown fields are rejected (422) rather than silently ignored, e.g.
    ``exclude_collected_within_days`` is not supported because the system does
    not record collections yet.
    """
    model_config = ConfigDict(extra="forbid")

    origin_lat: float = Field(ge=-90.0, le=90.0, allow_inf_nan=False)
    origin_lng: float = Field(ge=-180.0, le=180.0, allow_inf_nan=False)
    top_n: int = Field(default_factory=lambda: _collector_settings().collector_default_top_n,
                       ge=1, le=50)
    search_radius_km: float = Field(
        default_factory=lambda: _collector_settings().collector_default_radius_km,
        gt=0.0, allow_inf_nan=False)
    # 0 = nearest only, 1 = most WCO only.
    weight_volume: float = Field(
        default_factory=lambda: _collector_settings().collector_default_weight_volume,
        ge=0.0, le=1.0, allow_inf_nan=False)
    wco_basis: WcoBasisLiteral = "latest_week"
    min_wco_liters: float = Field(default=0.0, ge=0.0, le=MAX_WEEKLY_LITERS, allow_inf_nan=False)
    establishment_types: list[EstablishmentTypeLiteral] | None = Field(default=None, max_length=10)
    barangays: list[str] | None = Field(default=None, max_length=100)
    cost_metric: CostMetricLiteral = "distance"

    @field_validator("barangays")
    @classmethod
    def _clean_barangays(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return None
        cleaned = []
        for b in v:
            b = (b or "").strip()
            if len(b) > 120:
                raise ValueError("barangay names are at most 120 characters")
            if b:
                cleaned.append(b)
        return cleaned or None

    @field_validator("establishment_types", mode="before")
    @classmethod
    def _legacy_types(cls, v):
        return [_current_type(t) for t in v] if isinstance(v, list) else v

    @field_validator("establishment_types")
    @classmethod
    def _empty_types_mean_all(cls, v):
        return v or None

    @model_validator(mode="after")
    def _check_origin_and_radius(self):
        _check_study_area(self.origin_lat, self.origin_lng)
        max_r = _collector_settings().collector_max_radius_km
        if self.search_radius_km > max_r:
            raise ValueError(f"search_radius_km must be at most {max_r:g}")
        return self


class CollectorOrigin(BaseModel):
    lat: float
    lng: float


# --- Demand-based collection plan (target volume, least road distance) ---------

class DemandRouteRequest(BaseModel):
    """Collect at least ``target_liters`` starting from a point, with the least road distance.

    Available WCO per establishment is a PLANNING ESTIMATE: the weekly value on
    ``wco_basis`` × ``accumulation_weeks`` (the assumed weeks since the last
    pickup). The system does not track collections or real-time stock.
    """
    model_config = ConfigDict(extra="forbid")

    origin_lat: float = Field(ge=-90.0, le=90.0, allow_inf_nan=False)
    origin_lng: float = Field(ge=-180.0, le=180.0, allow_inf_nan=False)
    target_liters: float = Field(gt=0.0, le=100_000.0, allow_inf_nan=False)
    wco_basis: WcoBasisLiteral = "avg_4_weeks"
    accumulation_weeks: int = Field(default=1, ge=1, le=12)
    search_radius_km: float = Field(
        default_factory=lambda: _collector_settings().collector_default_radius_km,
        gt=0.0, allow_inf_nan=False)
    return_to_start: bool = False

    @model_validator(mode="after")
    def _check_origin_and_radius(self):
        _check_study_area(self.origin_lat, self.origin_lng)
        max_r = _collector_settings().collector_max_radius_km
        if self.search_radius_km > max_r:
            raise ValueError(f"search_radius_km must be at most {max_r:g}")
        return self


class DemandStop(BaseModel):
    sequence: int
    establishment_id: int
    wco_code: str
    name: str
    type: str
    barangay: str | None
    lat: float
    lng: float
    data_source: str
    # Estimated available WCO (L) = weekly estimate × accumulation weeks.
    available_liters: float
    weekly_liters: float
    wco_basis_used: WcoBasisLiteral
    # Planned pickup (L): all of it, except at the stop that reaches the target.
    planned_liters: float
    partial: bool
    cumulative_liters: float
    remaining_after_liters: float
    leg_distance_km: float
    cumulative_distance_km: float
    leg_duration_min: float
    flags: list[str] = []


class DemandCandidate(BaseModel):
    """A reachable establishment the optimiser could choose from (for the map)."""
    establishment_id: int
    name: str
    lat: float
    lng: float
    available_liters: float
    selected: bool


class DemandExcluded(BaseModel):
    establishment_id: int
    name: str
    reason: Literal["invalid_coordinates", "no_wco_estimate", "unreachable"]


class DemandRouteResponse(BaseModel):
    model_config = ConfigDict(protected_namespaces=())
    # ok: plan found · insufficient: the reachable candidates hold less than the target ·
    # no_candidates: nothing usable within the radius · no_route: enough WCO but no
    # road-connected order reaches the target.
    status: Literal["ok", "insufficient", "no_candidates", "no_route"]
    message: str
    origin: CollectorOrigin
    parameters: DemandRouteRequest
    target_liters: float
    planned_total_liters: float
    # Sum of the estimated available WCO of every reachable candidate.
    max_available_liters: float
    stops: list[DemandStop] = []
    total_distance_km: float | None = None
    return_leg_km: float | None = None
    # Driving time from OSRM (no time at the stops).
    estimated_duration_min: float | None = None
    # exact: optimal for these candidates and road distances · heuristic: not guaranteed.
    method: Literal["exact", "heuristic"] | None = None
    optimal_for_candidates: bool = False
    algorithm: str = ""
    # Which OSRM profile the distances come from: "shortest" (distance-weighted
    # server) or "fastest" (road distance of the fastest path).
    distance_profile: Literal["shortest", "fastest"] = "fastest"
    candidates_considered: int = 0
    candidates: list[DemandCandidate] = []
    excluded: list[DemandExcluded] = []
    geometry: list[list[float]] | None = None          # [[lat, lng], ...]
    geometry_geojson: dict | None = None
    model_version: str | None = None
    warnings: list[str] = []
    computation_time_ms: float = 0.0
    generated_at: datetime


class CollectorRankingResult(BaseModel):
    rank: int
    establishment_id: int
    wco_code: str
    name: str
    type: str
    barangay: str | None
    lat: float
    lng: float
    data_source: str
    # Liters per week on the basis actually used (may differ from the requested
    # basis: see flags "forecast_fallback").
    wco_liters: float
    wco_basis_used: WcoBasisLiteral
    # Week the value refers to: the latest record's week, or the forecast week.
    wco_data_date: date | None
    road_distance_km: float
    road_duration_min: float
    straight_line_km: float
    # Min–max scores are relative to the reachable candidates of THIS query.
    volume_score: float
    proximity_score: float
    composite_score: float
    liters_per_km: float
    flags: list[str] = []


class CollectorRankingResponse(BaseModel):
    model_config = ConfigDict(protected_namespaces=())
    origin: CollectorOrigin
    parameters: CollectorRankingRequest
    # "osrm" = road distances/times from OSRM; "estimated" = straight line ×
    # circuity factor and an assumed average speed (OSRM unavailable).
    routing_source: Literal["osrm", "estimated"]
    # Establishments returned by the spatial pre-filter (radius + filters, nearest first).
    candidates_considered: int
    excluded_below_min_wco: int
    excluded_unreachable: int
    # Candidates that were scored (the population the scores are relative to).
    ranked_count: int
    results: list[CollectorRankingResult]
    model_version: str | None = None
    warnings: list[str] = []
    units: dict[str, str] = {}
    cached: bool = False
    generated_at: datetime


# --- Saved routes ------------------------------------------------------------

class SavedRouteCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    depot_name: str = Field(max_length=255)
    depot_lat: float = Field(ge=-90.0, le=90.0, allow_inf_nan=False)
    depot_lng: float = Field(ge=-180.0, le=180.0, allow_inf_nan=False)
    total_distance_km: float = Field(ge=0.0, allow_inf_nan=False)
    total_establishments: int = Field(ge=0)
    total_wco_liters: float = Field(ge=0.0, allow_inf_nan=False)
    estimated_duration_min: float = Field(ge=0.0, allow_inf_nan=False)
    algorithm: str = Field(max_length=100)
    stops_json: list | None = None
    geometry_json: list | None = None


class SavedRouteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    depot_name: str
    depot_lat: float
    depot_lng: float
    total_distance_km: float
    total_establishments: int
    total_wco_liters: float
    estimated_duration_min: float
    algorithm: str
    stops_json: list | None = None
    geometry_json: list | None = None
    created_at: datetime


# ── Live location sharing (app/routers/tracking.py) ──────────────────────────

class CollectorLocationIn(BaseModel):
    """One GPS fix from a user who opted in to sharing while navigating."""
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    accuracy_m: float | None = Field(default=None, ge=0, le=10_000)
    heading_deg: float | None = Field(default=None, ge=0, lt=360)
    # Device time of the fix (ISO 8601 with an offset).
    recorded_at: datetime
    route_id: int | None = Field(default=None, ge=1)


class CollectorLocationConfigOut(BaseModel):
    enabled: bool
    interval_seconds: int
    retention_days: int
    live_minutes: int


class CollectorLocationOut(BaseModel):
    user_id: int
    full_name: str
    role: str
    lat: float
    lng: float
    accuracy_m: float | None = None
    heading_deg: float | None = None
    recorded_at: datetime
    received_at: datetime | None = None
    route_id: int | None = None