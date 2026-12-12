# SmartLearn PostgreSQL setup (run once, as administrator).
# Creates the "smartlearn" login role and the "smartlearn" database on the
# PostgreSQL 18 server that is already installed on this computer.
# It also enables the pgvector extension (CREATE EXTENSION vector) in template1
# and in the smartlearn database, so every new database inherits it.
# The script temporarily allows local trust login to reach the server, then
# restores the original pg_hba.conf, so existing passwords do not change.

$ErrorActionPreference = 'Stop'

$pgRoot  = 'C:\Program Files\PostgreSQL\18'
$dataDir = Join-Path $pgRoot 'data'
$hba     = Join-Path $dataDir 'pg_hba.conf'
$backup  = Join-Path $dataDir 'pg_hba.conf.smartlearn-backup'
$psql    = Join-Path $pgRoot 'bin\psql.exe'
$createdb = Join-Path $pgRoot 'bin\createdb.exe'
$service = 'postgresql-x64-18'

if (-not (Test-Path $hba)) { throw "pg_hba.conf not found at $hba" }

function Wait-Ready {
  for ($i = 0; $i -lt 30; $i++) {
    $state = (Get-Service $service).Status
    if ($state -eq 'Running') { return }
    Start-Sleep -Seconds 1
  }
  throw 'PostgreSQL did not become ready'
}

Write-Host 'Backing up pg_hba.conf ...'
Copy-Item $hba $backup -Force

try {
  Write-Host 'Switching local authentication to trust (temporary) ...'
  (Get-Content $hba) -replace 'scram-sha-256', 'trust' | Set-Content $hba -Encoding ascii
  Restart-Service $service
  Wait-Ready

  Write-Host 'Creating role and database ...'
  $sql = @'
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'smartlearn') THEN
    ALTER ROLE smartlearn WITH LOGIN PASSWORD 'smartlearn' CREATEDB;
  ELSE
    CREATE ROLE smartlearn WITH LOGIN PASSWORD 'smartlearn' CREATEDB;
  END IF;
END
$$;
'@
  $sqlFile = Join-Path $env:TEMP 'smartlearn-role.sql'
  Set-Content -Path $sqlFile -Value $sql -Encoding ascii
  & $psql -U postgres -h 127.0.0.1 -v ON_ERROR_STOP=1 -f $sqlFile
  if ($LASTEXITCODE -ne 0) { throw 'Role creation failed' }
  Remove-Item $sqlFile -Force

  & $psql -U postgres -h 127.0.0.1 -tAc "SELECT 1 FROM pg_database WHERE datname = 'smartlearn'" | Out-Null
  $exists = & $psql -U postgres -h 127.0.0.1 -tAc "SELECT 1 FROM pg_database WHERE datname = 'smartlearn'"
  if (($exists | Out-String).Trim() -ne '1') {
    & $createdb -U postgres -h 127.0.0.1 -O smartlearn smartlearn
    if ($LASTEXITCODE -ne 0) { throw 'Database creation failed' }
  }

  & $psql -U postgres -h 127.0.0.1 -d smartlearn -v ON_ERROR_STOP=1 -c 'GRANT ALL ON SCHEMA public TO smartlearn;'
  if ($LASTEXITCODE -ne 0) { throw 'Grant failed' }

  Write-Host 'Enabling the pgvector extension ...'
  $available = & $psql -U postgres -h 127.0.0.1 -d postgres -tAc "SELECT 1 FROM pg_available_extensions WHERE name = 'vector'"
  if (($available | Out-String).Trim() -eq '1') {
    # template1 is the default template for new databases, so test databases
    # and any new database get the extension without superuser access.
    & $psql -U postgres -h 127.0.0.1 -d template1 -v ON_ERROR_STOP=1 -c 'CREATE EXTENSION IF NOT EXISTS vector;'
    if ($LASTEXITCODE -ne 0) { throw 'pgvector setup failed on template1' }
    & $psql -U postgres -h 127.0.0.1 -d smartlearn -v ON_ERROR_STOP=1 -c 'CREATE EXTENSION IF NOT EXISTS vector;'
    if ($LASTEXITCODE -ne 0) { throw 'pgvector setup failed on smartlearn' }
  }
  else {
    Write-Warning 'pgvector is not installed in this PostgreSQL server.'
    Write-Warning 'Download vector.v<version>-pg18.zip from https://github.com/andreiramani/pgvector_pgsql_windows/releases'
    Write-Warning 'and copy it into C:\Program Files\PostgreSQL\18, then run npm run db:setup again.'
  }
}
finally {
  Write-Host 'Restoring pg_hba.conf ...'
  Copy-Item $backup $hba -Force
  Restart-Service $service
  Wait-Ready
  Remove-Item $backup -Force
}

Write-Host 'Checking the smartlearn login ...'
$env:PGPASSWORD = 'smartlearn'
& $psql -U smartlearn -h 127.0.0.1 -d smartlearn -tAc 'SELECT current_database(), current_user;'
if ($LASTEXITCODE -ne 0) { throw 'smartlearn login failed' }
$env:PGPASSWORD = $null

Write-Host 'Done: role smartlearn / password smartlearn, database smartlearn.'
