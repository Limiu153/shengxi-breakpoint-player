$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$iconDirectory = Join-Path $root "assets\icons"
New-Item -ItemType Directory -Path $iconDirectory -Force | Out-Null

function New-AppIcon {
    param(
        [int]$Size,
        [string]$Path
    )

    $bitmap = New-Object System.Drawing.Bitmap($Size, $Size)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

    $background = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(24, 46, 36))
    $graphics.FillRectangle($background, 0, 0, $Size, $Size)

    $glow = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(42, 216, 255, 106))
    $glowSize = [int]($Size * 0.78)
    $glowOffset = [int]($Size * 0.25)
    $graphics.FillEllipse($glow, $glowOffset, -$glowOffset, $glowSize, $glowSize)

    $lime = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(216, 255, 106))
    $orange = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 145, 104))
    $barWidth = [int]($Size * 0.115)
    $barHeight = [int]($Size * 0.37)
    $gap = [int]($Size * 0.055)
    $totalWidth = $barWidth * 2 + $gap
    $left = [int](($Size - $totalWidth) / 2)
    $top = [int](($Size - $barHeight) / 2)

    $graphics.FillRectangle($lime, $left, $top, $barWidth, $barHeight)
    $graphics.FillRectangle($lime, $left + $barWidth + $gap, $top, $barWidth, $barHeight)

    $dotSize = [int]($Size * 0.12)
    $graphics.FillEllipse($orange, [int](($Size - $dotSize) / 2), [int]($Size * 0.76), $dotSize, $dotSize)

    $bitmap.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose()
    $bitmap.Dispose()
    $background.Dispose()
    $glow.Dispose()
    $lime.Dispose()
    $orange.Dispose()
}

New-AppIcon -Size 192 -Path (Join-Path $iconDirectory "icon-192.png")
New-AppIcon -Size 512 -Path (Join-Path $iconDirectory "icon-512.png")
Write-Output "Generated PWA icons."
