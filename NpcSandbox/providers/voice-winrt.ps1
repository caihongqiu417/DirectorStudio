# Windows PowerShell 5.1 hosts WinRT. Keep this script ASCII for legacy code pages.
# Receive UTF-8 JSON on stdin, emit a little-endian byte count and WAV per line.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$null = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType=WindowsRuntime]
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$voices = @([Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices |
    Where-Object { $_.Language -eq 'zh-CN' } | Sort-Object DisplayName)
if (!$voices.Count) { throw 'No local zh-CN WinRT speech voice is installed.' }

# The two asynchronous WinRT methods have different result types.
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
$toSpeech = $asTask.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
$toSize = $asTask.MakeGenericMethod([uint32])

$inputReader = [IO.StreamReader]::new([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
$lines = ConvertFrom-Json -InputObject $inputReader.ReadToEnd()
$outputStream = [Console]::OpenStandardOutput()
$synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
try {
    foreach ($line in $lines) {
        # The SDK and the neural provider use alternating female / male slots.
        # Three installed voices must not wrap the fourth slot to voice zero.
        $gender = if ($line.voice % 2) { 'Male' } else { 'Female' }
        $matching = @($voices | Where-Object { $_.Gender.ToString() -eq $gender })
        $slot = [int][Math]::Floor($line.voice / 2)
        $pitch = $line.pitch
        if ($matching.Count) {
            $synth.Voice = $matching[$slot % $matching.Count]
            if ($slot -ge $matching.Count) { $pitch *= 0.91 }
        } else {
            $synth.Voice = $voices[$line.voice % $voices.Count]
        }
        # Older versions of Windows may only expose the default speaking style.
        if ($null -ne $synth.Options.AudioPitch) { $synth.Options.AudioPitch = $pitch }
        if ($null -ne $synth.Options.SpeakingRate) { $synth.Options.SpeakingRate = $line.rate }
        $op = $synth.SynthesizeTextToStreamAsync($line.text)
        $stream = $toSpeech.Invoke($null, @($op)).GetAwaiter().GetResult()
        try {
            $reader = [Windows.Storage.Streams.DataReader]::new($stream)
            try {
                $load = $reader.LoadAsync($stream.Size)
                $count = $toSize.Invoke($null, @($load)).GetAwaiter().GetResult()
                if ($count -ne $stream.Size) { throw 'Incomplete speech stream.' }
                $bytes = [byte[]]::new($count)
                $reader.ReadBytes($bytes)
                $outputStream.Write([BitConverter]::GetBytes($count), 0, 4)
                $outputStream.Write($bytes, 0, $count)
            } finally { $reader.Dispose() }
        } finally { $stream.Dispose() }
    }
    $outputStream.Flush()
} finally { $synth.Dispose() }
