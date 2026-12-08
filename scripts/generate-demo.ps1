$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Speech

$root = Split-Path -Parent $PSScriptRoot
$audioDirectory = Join-Path $root "assets\audio"
$tempRoot = Join-Path $root ".tmp"
$tempDirectory = Join-Path $tempRoot ("demo-audio-" + [System.Guid]::NewGuid().ToString("N"))

New-Item -ItemType Directory -Path $audioDirectory -Force | Out-Null
New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null
New-Item -ItemType Directory -Path $tempDirectory | Out-Null

$lessons = @(
    @{
        Id = "coffee-river"
        Sentences = @(
            "Last weekend, I found a tiny coffee shop near the river.",
            "The owner told me it had opened only three months earlier.",
            "He learned to roast beans while living in Melbourne.",
            "Every cup on the menu comes with a handwritten note.",
            'Mine said, "Take your time. The morning can wait."',
            "I stayed for an hour and watched the rain drift past the window.",
            "By the time I left, the streets were glowing with light.",
            "It was the quietest afternoon I had enjoyed in months."
        )
    },
    @{
        Id = "night-train"
        Sentences = @(
            "The last train left the station at eleven forty.",
            "I found an empty carriage at the very end.",
            "Across from me, an old man was reading a letter.",
            "He smiled when he noticed that I was watching.",
            '"Some journeys are better without a destination," he said.',
            "For once, I decided not to check the time."
        )
    },
    @{
        Id = "better-meeting"
        Sentences = @(
            "Our weekly meeting always started in the same way.",
            "Everyone shared one win and one problem.",
            "Today, I finally mentioned the delay in our schedule.",
            "Instead of arguing, the team began asking useful questions.",
            "We left with a smaller plan and a clearer deadline.",
            "It turns out that honesty can save everyone time."
        )
    }
)

function Read-ChunkData {
    param(
        [byte[]]$Bytes,
        [string]$ChunkId
    )

    $offset = 12
    while ($offset + 8 -le $Bytes.Length) {
        $currentId = [System.Text.Encoding]::ASCII.GetString($Bytes, $offset, 4)
        $size = [BitConverter]::ToInt32($Bytes, $offset + 4)
        if ($currentId -eq $ChunkId) {
            return [PSCustomObject]@{
                Data = [byte[]]$Bytes[($offset + 8)..($offset + 7 + $size)]
                Size = $size
            }
        }
        $offset += 8 + $size + ($size % 2)
    }
    throw "WAV chunk '$ChunkId' was not found."
}

function Join-WavFiles {
    param(
        [string[]]$Paths,
        [string]$OutputPath
    )

    $firstBytes = [System.IO.File]::ReadAllBytes($Paths[0])
    $formatChunk = Read-ChunkData -Bytes $firstBytes -ChunkId "fmt "
    $format = $formatChunk.Data
    $channels = [BitConverter]::ToInt16($format, 2)
    $sampleRate = [BitConverter]::ToInt32($format, 4)
    $bitsPerSample = [BitConverter]::ToInt16($format, 14)
    $blockAlign = [BitConverter]::ToInt16($format, 12)
    $bytesPerSecond = $sampleRate * $blockAlign
    $silence = New-Object byte[] ([Math]::Round($bytesPerSecond * 0.46))
    $allAudio = New-Object System.Collections.Generic.List[byte]
    $timings = New-Object System.Collections.Generic.List[object]
    $totalAudioBytes = 0

    for ($index = 0; $index -lt $Paths.Count; $index += 1) {
        if ($index -gt 0) {
            $allAudio.AddRange($silence)
            $totalAudioBytes += $silence.Length
        }

        $bytes = [System.IO.File]::ReadAllBytes($Paths[$index])
        $dataChunk = Read-ChunkData -Bytes $bytes -ChunkId "data"
        $start = $totalAudioBytes / $bytesPerSecond
        $allAudio.AddRange($dataChunk.Data)
        $totalAudioBytes += $dataChunk.Size
        $end = $totalAudioBytes / $bytesPerSecond
        $timings.Add([PSCustomObject]@{
            Start = [Math]::Round($start, 2)
            End = [Math]::Round($end, 2)
        })
    }

    $stream = [System.IO.File]::Open($OutputPath, [System.IO.FileMode]::Create)
    $writer = New-Object System.IO.BinaryWriter($stream)
    try {
        $writer.Write([System.Text.Encoding]::ASCII.GetBytes("RIFF"))
        $writer.Write([int](36 + $allAudio.Count))
        $writer.Write([System.Text.Encoding]::ASCII.GetBytes("WAVE"))
        $writer.Write([System.Text.Encoding]::ASCII.GetBytes("fmt "))
        $writer.Write([int]$format.Length)
        $writer.Write($format)
        $writer.Write([System.Text.Encoding]::ASCII.GetBytes("data"))
        $writer.Write([int]$allAudio.Count)
        $writer.Write($allAudio.ToArray())
    } finally {
        $writer.Dispose()
        $stream.Dispose()
    }

    return [PSCustomObject]@{
        Duration = [Math]::Round($totalAudioBytes / $bytesPerSecond, 2)
        Timings = $timings
        Channels = $channels
        SampleRate = $sampleRate
        BitsPerSample = $bitsPerSample
    }
}

try {
    $synthesizer = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $installedVoices = $synthesizer.GetInstalledVoices() |
        Where-Object { $_.Enabled }
    $selectedVoice = $null
    foreach ($voice in $installedVoices) {
        try {
            $synthesizer.SelectVoice($voice.VoiceInfo.Name)
            $selectedVoice = $voice
            break
        } catch {
            Write-Output ("Voice unavailable: {0}" -f $voice.VoiceInfo.Name)
        }
    }
    if (-not $selectedVoice) {
        throw "No usable speech synthesis voice is available."
    }
    Write-Output ("Using voice: {0}" -f $selectedVoice.VoiceInfo.Name)
    $synthesizer.Rate = -2
    $synthesizer.Volume = 96

    foreach ($lesson in $lessons) {
        $sentencePaths = New-Object System.Collections.Generic.List[string]
        for ($index = 0; $index -lt $lesson.Sentences.Count; $index += 1) {
            $path = Join-Path $tempDirectory ("{0}-{1}.wav" -f $lesson.Id, ($index + 1))
            $synthesizer.SetOutputToWaveFile($path)
            $synthesizer.Speak($lesson.Sentences[$index])
            $synthesizer.SetOutputToNull()
            $sentencePaths.Add($path)
        }

        $outputPath = Join-Path $audioDirectory ("{0}.wav" -f $lesson.Id)
        $result = Join-WavFiles -Paths $sentencePaths.ToArray() -OutputPath $outputPath
        Write-Output ("{0}: duration={1}, timings={2}" -f $lesson.Id, $result.Duration, (($result.Timings | ForEach-Object { "{0}-{1}" -f $_.Start, $_.End }) -join ", "))
    }

    $synthesizer.Dispose()
} finally {
    $resolvedTemp = [System.IO.Path]::GetFullPath($tempDirectory)
    if ($resolvedTemp.StartsWith([System.IO.Path]::GetFullPath($tempRoot)) -and
        $resolvedTemp.Contains("demo-audio-") -and
        (Test-Path -LiteralPath $resolvedTemp)) {
        Remove-Item -LiteralPath $resolvedTemp -Recurse -Force
    }
}
