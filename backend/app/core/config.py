"""Application configuration loaded from environment variables.

All settings come from a .env file (see backend/.env.example). Never hardcode
secrets here. pydantic-settings validates and types every value at startup,
so a missing or malformed variable fails loudly instead of silently.
"""
from functools import lru_cache

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Placeholder values that must never be accepted as a real signing secret.
# The first one was the hardcoded default in earlier versions of this file and
# is public in the repository history, so any token signed with it is forgeable.
_KNOWN_INSECURE_SECRETS = {
    "CHANGE_ME_dev_only_secret",
    "change-me",
    "changeme",
    "secret",
    "<generate-a-random-64-char-hex-string>",
}


def running_on_vercel() -> bool:
    """True inside a Vercel build or function (Vercel sets these system variables)."""
    import os
    return bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"))


def normalize_database_url(url: str) -> str:
    """Make Supabase-style URLs use the installed Psycopg 3 driver.

    Supabase's dashboard hands out ``postgresql://...`` (and some tools emit
    ``postgres://...``). SQLAlchemy maps both to psycopg2, which is not
    installed, so rewrite them to ``postgresql+psycopg://``.
    """
    url = url.strip()
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", extra="ignore", protected_namespaces=("settings_",)
    )

    # --- Environment ---
    # "development" | "production" | "test". Only affects log verbosity and
    # a few safety messages; security checks apply in every environment.
    app_env: str = "development"

    # --- Database ---
    # Supabase connection string. Format:
    # postgresql+psycopg://postgres.<ref>:<password>@<pooler-host>:<port>/postgres
    #   local machine / long-running server: Session pooler (port 5432)
    #   Vercel functions (serverless):        Transaction pooler (port 6543)
    database_url: str
    # Used instead of DATABASE_URL by the retraining worker process (it holds
    # a session-level advisory lock, so it needs the Session pooler, port 5432).
    worker_database_url: str = ""
    # SSL for non-local PostgreSQL hosts unless the URL sets sslmode itself.
    db_sslmode: str = "require"
    # Per-process connection pool. Keep small: every serverless instance has its own pool.
    db_pool_size: int = 3
    db_max_overflow: int = 2

    # --- Auth ---
    # REQUIRED. Generate with: python -c "import secrets; print(secrets.token_hex(32))"
    jwt_secret: str
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24  # 1 day
    # Public self-registration always creates *viewer* accounts. Set to false
    # to disable self-registration entirely (admins can still create users).
    allow_public_registration: bool = True

    # --- App ---
    project_name: str = "WCO Predictive Mapping System"
    api_v1_prefix: str = "/api/v1"

    # Comma-separated list of allowed frontend origins for CORS.
    # In production set this to your Vercel URL.
    cors_origins: str = "http://localhost:3000"

    # Center of the map (Batangas City, Batangas).
    map_center_lat: float = 13.7565
    map_center_lng: float = 121.0583

    # Study-area bounding box used to validate establishment coordinates.
    # Generous on purpose: it includes Verde Island (part of Batangas City)
    # and rejects swapped lat/lng, which would land in another country.
    study_area_lat_min: float = 13.2
    study_area_lat_max: float = 14.4
    study_area_lng_min: float = 120.3
    study_area_lng_max: float = 121.8

    # --- Data provenance ---
    # Applied to new WCO records / establishments that don't state a source.
    # For the final defense (synthetic dataset) set DEFAULT_DATA_SOURCE=synthetic.
    default_data_source: str = "unspecified"

    # --- Forecasting / automatic batch retraining ---
    auto_retrain_enabled: bool = True
    # Who executes queued retraining jobs:
    #   "inprocess" — this API process trains (local development, single server)
    #   "worker"    — the API only queues jobs; scripts/retrain_worker.py trains
    # Empty = "worker" on Vercel (serverless functions cannot run background
    # training reliably), otherwise "inprocess".
    retrain_executor: str = ""
    # Transient failures (not data-validation failures) are retried automatically.
    retrain_max_attempts: int = 3
    # Worker loop: how often it looks for due jobs and refreshes its heartbeat.
    worker_poll_seconds: float = 5.0
    worker_heartbeat_seconds: float = 15.0
    # Rapid edits within this window are coalesced into ONE retraining job.
    retrain_debounce_seconds: float = 20.0
    # How often each worker checks the database for a pending job it did not
    # schedule itself (queued by another worker or by a script). 0 = off.
    retrain_poll_seconds: float = 30.0
    # Local directory for model artifact files (a cache; the database holds
    # the durable copy). Empty = app/services/model_artifacts.
    model_artifact_dir: str = ""
    ml_random_seed: int = 42
    ml_max_epochs: int = 80
    ml_patience: int = 8
    # Chronological split (calendar weeks, counted back from the latest record):
    # the last ML_TEST_WEEKS are held out for evaluation; the ML_VAL_WEEKS
    # before them are used only for early stopping.
    ml_test_weeks: int = 16
    ml_val_weeks: int = 6
    # An establishment's records must span at least this many weeks before the
    # API forecasts for it (the LSTM input window is 12 weeks; shorter histories
    # roughly double the error, see docs/ML_TRAINING_AND_EVALUATION.md).
    ml_min_history_weeks: int = 12
    # Weeks need not be consecutive: at least this many of the last 12 weeks must
    # have a record; the rest are interpolated from neighbouring records for the
    # forecast input only (8 of 12 kept 1-week-ahead MAE within ~10% of complete data).
    ml_min_observed_weeks: int = 8
    # Serve the bundled pre-audit model until the first model is trained.
    ml_bundled_fallback: bool = True
    # Give the LSTM each input week's position in the year (week-of-year sin/cos). Off by
    # default: on the v2 dataset it did not beat the volume-only model (docs/official-dataset/
    # v2-osm/EVALUATION.md). False = volume-only model.
    ml_calendar_inputs: bool = False
    # Divide a city-wide week-of-year index (estimated from the training weeks) out of
    # every series before the LSTM, and multiply it back onto the forecasts. Default since
    # 2026-12-09 together with window normalisation (docs/official-dataset/v2-osm/EVALUATION.md).
    ml_seasonal_adjustment: bool = True
    # Divide each 12-week input window by its own mean, so the LSTM predicts next week
    # relative to recent volume (limits drift in the 13-week recursive forecast).
    ml_window_normalization: bool = True

    # --- GIS ---
    # Gi* fixed distance band (metres). See docs/ML_TRAINING_AND_EVALUATION.md §9
    # for the sensitivity analysis behind choosing it.
    gis_band_m: float = 1500.0

    # --- Routing ---
    # The public OSRM demo server has a fair-use policy and no SLA; point this
    # at a self-hosted OSRM instance for anything beyond a demonstration.
    osrm_base_url: str = "https://router.project-osrm.org"
    # Self-hosted OSRM (see osrm/README.md). OSRM_FASTEST_URL serves the stock car
    # profile (time-optimal) and is used for ALL routing; empty = OSRM_BASE_URL.
    # OSRM_SHORTEST_URL serves car-shortest (distance-optimal); empty = shortest
    # routes are approximated from the fastest server's alternatives.
    osrm_fastest_url: str = ""
    osrm_shortest_url: str = ""
    osrm_timeout_seconds: float = 12.0
    # Point-to-point route options are cached per (rounded origin, establishment, mode).
    route_cache_ttl_seconds: float = 120.0
    # A pin farther than this from where the road route starts/ends gets a dashed connector.
    route_connector_min_m: float = 30.0
    # Average speed used to turn route distance into an estimated duration.
    route_avg_speed_kmh: float = 30.0

    # --- Collector Finder (POST /analysis/collector-ranking) ---
    # Shorter than osrm_timeout_seconds: the query re-runs as the collector drags
    # the origin marker, so a slow OSRM should fall back quickly instead of hanging.
    collector_osrm_timeout_seconds: float = 4.0
    # Road ≈ straight line × this factor when OSRM is unavailable (an ASSUMPTION;
    # results computed with it are labelled routing_source="estimated").
    collector_circuity_factor: float = 1.3
    # The PostGIS pre-filter keeps at most this many straight-line-nearest candidates.
    collector_max_candidates: int = 50
    collector_default_top_n: int = 10
    collector_default_radius_km: float = 10.0
    collector_max_radius_km: float = 50.0
    collector_default_weight_volume: float = 0.5
    # A candidate is flagged stale_data when its latest record's week ended more
    # than this many days ago.
    collector_stale_days: int = 14
    # Results are cached per (rounded origin, parameters). Estimated (OSRM-down)
    # results are cached briefly so the ranking switches back to road distances soon.
    collector_cache_ttl_seconds: float = 300.0
    collector_estimated_cache_ttl_seconds: float = 60.0
    # Origin rounding for the cache key and the computation: 4 decimals ≈ 11 m.
    collector_origin_decimals: int = 4

    # --- Live location sharing (POST /analysis/collector-location) ---
    # Off by default. Positions are personal data: users opt in per navigation
    # session, only admins see the live layer, and rows older than the retention
    # period are deleted automatically.
    collector_location_sharing_enabled: bool = False
    collector_location_retention_days: int = 30
    # How often the browser sends a position while navigating.
    collector_location_interval_seconds: int = 15
    # The admin layer shows each person's latest position newer than this.
    collector_location_live_minutes: int = 30

    @field_validator("database_url")
    @classmethod
    def _normalize_db_url(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("DATABASE_URL is empty. See backend/.env.example.")
        return normalize_database_url(v)

    @field_validator("worker_database_url")
    @classmethod
    def _normalize_worker_url(cls, v: str) -> str:
        return normalize_database_url(v) if v and v.strip() else ""

    @field_validator("jwt_secret")
    @classmethod
    def _require_strong_secret(cls, v: str) -> str:
        v = (v or "").strip()
        if v in _KNOWN_INSECURE_SECRETS or v.upper().startswith("CHANGE_ME"):
            raise ValueError(
                "JWT_SECRET is a known placeholder. Generate a real one with: "
                "python -c \"import secrets; print(secrets.token_hex(32))\""
            )
        if len(v) < 32:
            raise ValueError("JWT_SECRET must be at least 32 characters long.")
        return v

    @field_validator("default_data_source")
    @classmethod
    def _valid_source(cls, v: str) -> str:
        from app.core.constants import DATA_SOURCES
        if v not in DATA_SOURCES:
            raise ValueError(f"DEFAULT_DATA_SOURCE must be one of {sorted(DATA_SOURCES)}")
        return v

    @field_validator("retrain_executor")
    @classmethod
    def _valid_executor(cls, v: str) -> str:
        v = (v or "").strip().lower()
        if v not in ("", "inprocess", "worker"):
            raise ValueError('RETRAIN_EXECUTOR must be "inprocess", "worker", or empty')
        return v

    @model_validator(mode="after")
    def _valid_collector_settings(self) -> "Settings":
        if self.collector_circuity_factor < 1.0:
            raise ValueError("COLLECTOR_CIRCUITY_FACTOR must be >= 1 (road distance is never "
                             "shorter than the straight line)")
        if not 1 <= self.collector_max_candidates <= 500:
            raise ValueError("COLLECTOR_MAX_CANDIDATES must be between 1 and 500")
        if not 1 <= self.collector_default_top_n <= min(50, self.collector_max_candidates):
            raise ValueError("COLLECTOR_DEFAULT_TOP_N must be between 1 and "
                             "min(50, COLLECTOR_MAX_CANDIDATES)")
        if not 0 < self.collector_default_radius_km <= self.collector_max_radius_km:
            raise ValueError("COLLECTOR_DEFAULT_RADIUS_KM must be > 0 and <= COLLECTOR_MAX_RADIUS_KM")
        if not 0.0 <= self.collector_default_weight_volume <= 1.0:
            raise ValueError("COLLECTOR_DEFAULT_WEIGHT_VOLUME must be between 0 and 1")
        if self.collector_osrm_timeout_seconds <= 0 or self.route_avg_speed_kmh <= 0:
            raise ValueError("COLLECTOR_OSRM_TIMEOUT_SECONDS and ROUTE_AVG_SPEED_KMH must be positive")
        if not 0 <= self.collector_origin_decimals <= 6:
            raise ValueError("COLLECTOR_ORIGIN_DECIMALS must be between 0 and 6")
        if not 1 <= self.collector_location_retention_days <= 365:
            raise ValueError("COLLECTOR_LOCATION_RETENTION_DAYS must be between 1 and 365")
        if not 5 <= self.collector_location_interval_seconds <= 300:
            raise ValueError("COLLECTOR_LOCATION_INTERVAL_SECONDS must be between 5 and 300")
        if not 1 <= self.collector_location_live_minutes <= 24 * 60:
            raise ValueError("COLLECTOR_LOCATION_LIVE_MINUTES must be between 1 and 1440")
        return self

    @property
    def osrm_fastest_base(self) -> str:
        """OSRM server for fastest routes and all tables (falls back to OSRM_BASE_URL)."""
        return (self.osrm_fastest_url.strip() or self.osrm_base_url).rstrip("/")

    @property
    def osrm_shortest_base(self) -> str:
        """OSRM server with the distance-weighted profile, or "" if none is configured."""
        return self.osrm_shortest_url.strip().rstrip("/")

    @property
    def effective_retrain_executor(self) -> str:
        if self.retrain_executor:
            return self.retrain_executor
        return "worker" if running_on_vercel() else "inprocess"

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
