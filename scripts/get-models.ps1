# Downloads the local AI for the tutor (about 3.1 GB) into models/, once. Each file is checked against
# its published SHA-256 before it is used. Delete the folder to remove everything.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$models = Join-Path (Split-Path $PSScriptRoot -Parent) 'models'
New-Item -ItemType Directory -Force $models | Out-Null

$files = @(
  @{ Name = 'llama-b13666-bin-win-vulkan-x64.zip'; Url = 'https://github.com/ggml-org/llama.cpp/releases/download/b13666/llama-b13666-bin-win-vulkan-x64.zip'
     Sha = '7a1719b223d23683241495c5af190db70bef311d61246f8b2c1f7e05f25b38ee' }
  @{ Name = 'bge-small-en-v1.5-q8_0.gguf'; Url = 'https://huggingface.co/ggml-org/bge-small-en-v1.5-Q8_0-GGUF/resolve/main/bge-small-en-v1.5-q8_0.gguf'
     Sha = 'f046db1dc724cf4f6f0a0c5917e922823b73eb1d27b8f9a9c2797f7866974804' }
  @{ Name = 'Qwen3.5-4B-Q4_K_M.gguf'; Url = 'https://huggingface.co/ggml-org/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf'
     Sha = '217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14' }
)
foreach ($file in $files) {
  $path = Join-Path $models $file.Name
  if ((Test-Path $path) -and (Get-FileHash $path -Algorithm SHA256).Hash -eq $file.Sha) { Write-Host "Already here: $($file.Name)"; continue }
  Write-Host "Downloading $($file.Name)"
  # curl.exe comes with Windows and continues a download that was interrupted.
  & curl.exe --location --fail --silent --show-error --retry 5 --continue-at - --output "$path.part" $file.Url
  if ($LASTEXITCODE -ne 0) { throw "Download failed: $($file.Name). Run this again to continue." }
  if ((Get-FileHash "$path.part" -Algorithm SHA256).Hash -ne $file.Sha) {
    Remove-Item "$path.part"
    throw "$($file.Name) does not match its published checksum, so it was deleted."
  }
  Move-Item -Force "$path.part" $path
}
$runner = Join-Path $models 'llama'
if (-not (Test-Path (Join-Path $runner 'llama-server.exe'))) {
  Expand-Archive -Force (Join-Path $models $files[0].Name) $runner
}
Write-Host 'The local AI is ready. Start the app as usual.'
