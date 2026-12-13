param([Parameter(Mandatory)][string]$Destination)
Add-Type -AssemblyName System.Drawing
$image = [Drawing.Bitmap]::new(128,128,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [Drawing.Graphics]::FromImage($image)
$graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
$tile = [Drawing.Drawing2D.GraphicsPath]::new()
foreach ($point in @(@(2,2,180),@(76,2,270),@(76,76,0),@(2,76,90))) {
    $tile.AddArc($point[0],$point[1],50,50,$point[2],90)
}
$tile.CloseFigure()
$background = [Drawing.Drawing2D.LinearGradientBrush]::new([Drawing.Point]::new(0,4),[Drawing.Point]::new(96,124),
    [Drawing.Color]::FromArgb(30,61,75),[Drawing.Color]::FromArgb(9,22,39))
$graphics.FillPath($background,$tile)
$graphics.DrawPath([Drawing.Pen]::new([Drawing.Color]::FromArgb(63,124,129),3),$tile)
$mint=[Drawing.Color]::FromArgb(145,239,221)
$sand=[Drawing.Color]::FromArgb(255,216,141)
function Draw-SkillStudioStar([int]$X,[int]$Y,[int]$Radius,[Drawing.Color]$Color) {
    $star = [Drawing.Drawing2D.GraphicsPath]::new()
    $q=$Radius*0.25
    $star.AddBezier($X,($Y-$Radius),($X+$q),($Y-$q),($X+$q),($Y-$q),($X+$Radius),$Y)
    $star.AddBezier(($X+$Radius),$Y,($X+$q),($Y+$q),($X+$q),($Y+$q),$X,($Y+$Radius))
    $star.AddBezier($X,($Y+$Radius),($X-$q),($Y+$q),($X-$q),($Y+$q),($X-$Radius),$Y)
    $star.AddBezier(($X-$Radius),$Y,($X-$q),($Y-$q),($X-$q),($Y-$q),$X,($Y-$Radius))
    $star.CloseFigure()
    $brush = [Drawing.SolidBrush]::new($Color)
    $graphics.FillPath($brush,$star)
    $brush.Dispose()
    $star.Dispose()
}
Draw-SkillStudioStar 56 72 44 $mint
Draw-SkillStudioStar 92 33 22 $sand
Draw-SkillStudioStar 99 97 12 $mint
$icon=[Drawing.Icon]::FromHandle($image.GetHicon())
$stream=[IO.File]::Create($Destination)
try { $icon.Save($stream) } finally {
    $stream.Dispose()
    $icon.Dispose()
    $background.Dispose()
    $tile.Dispose()
    $graphics.Dispose()
    $image.Dispose()
}
