# Build both OSRM images (fastest + shortest) for Batangas City — Windows PowerShell.
#
#   .\build.ps1                    build wco-osrm:car and wco-osrm:car-shortest
#   .\build.ps1 -Run               ...and start them on ports 5001 (fastest) and 5002 (shortest)
#   .\build.ps1 -Push -Registry ghcr.io/<user>   ...and push both images
param(
  [switch]$Run,
  [switch]$Push,
  [string]$Registry = "",
  [string]$Bbox = "120.92,13.50,121.22,13.90",
  [string]$PbfUrl = "https://download.geofabrik.de/asia/philippines-latest.osm.pbf",
  [string]$TagPrefix = "wco-osrm"
)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

New-Item -ItemType Directory -Force data | Out-Null
$pbf = Join-Path "data" "philippines-latest.osm.pbf"
if (-not (Test-Path $pbf) -or (Get-Item $pbf).Length -eq 0) {
  Write-Host "Downloading the Philippines extract from Geofabrik (once)..."
  $ProgressPreference = "SilentlyContinue"
  Invoke-WebRequest $PbfUrl -OutFile "$pbf.part" -UseBasicParsing
  Move-Item -Force "$pbf.part" $pbf
}

foreach ($profile in @("car", "car-shortest")) {
  Write-Host "-- Building ${TagPrefix}:$profile"
  docker build --build-arg "PROFILE=$profile" --build-arg "BBOX=$Bbox" -t "${TagPrefix}:$profile" .
  if ($LASTEXITCODE -ne 0) { throw "docker build failed for $profile" }
  if ($Push) {
    if (-not $Registry) { throw "Use -Registry, e.g. -Registry ghcr.io/<user>" }
    docker tag "${TagPrefix}:$profile" "$Registry/${TagPrefix}:$profile"
    docker push "$Registry/${TagPrefix}:$profile"
    if ($LASTEXITCODE -ne 0) { throw "docker push failed for $profile" }
  }
}

if ($Run) {
  docker rm -f wco-osrm-fastest wco-osrm-shortest 2>$null | Out-Null
  docker run -d --name wco-osrm-fastest  -p 5001:5000 "${TagPrefix}:car"
  docker run -d --name wco-osrm-shortest -p 5002:5000 "${TagPrefix}:car-shortest"
  Write-Host "Fastest:  http://localhost:5001   Shortest: http://localhost:5002"
  Write-Host "In backend\.env set  OSRM_FASTEST_URL=http://localhost:5001  OSRM_SHORTEST_URL=http://localhost:5002"
}
