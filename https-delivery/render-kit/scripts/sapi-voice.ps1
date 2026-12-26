param(
  [string]$Spec = "examples/rest-api.json",
  [string]$OutDir = "out/voice-test",
  [int]$Rate = 0,
  [string]$Prefix = ""
)
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SelectVoice("Microsoft Huihui Desktop")
$synth.Rate = $Rate
New-Item -ItemType Directory -Force $OutDir | Out-Null
$utf8 = New-Object System.Text.UTF8Encoding($false)
$jsonText = [System.IO.File]::ReadAllText((Resolve-Path $Spec), $utf8)
$videoSpec = $jsonText | ConvertFrom-Json
foreach ($line in $videoSpec.narration) {
  $path = Join-Path $OutDir ("{0}{1}.wav" -f $Prefix, $line.id)
  $synth.SetOutputToWaveFile($path)
  $synth.Speak($line.text)
  $synth.SetOutputToNull()
  Write-Host ("  {0} -> {1}" -f $line.id, $path)
}
$synth.Dispose()
