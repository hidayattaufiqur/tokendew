using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;

namespace Tokendew.App;

static class SproutIcon
{
    static readonly string[] Upright =
    [
        "................",
        "...dddd.........",
        "..dlllld..dddd..",
        "..dllgggddlllld.",
        "..dggggggdlgggd.",
        "...dggggddgggd..",
        "....dddgdggdd...",
        ".......dgd......",
        "........d.......",
        "........d.......",
        "........d.......",
        "...bbbbbbbbbb...",
        "..bsssssssssob..",
        "..boooooooooob..",
        "...boooooooob...",
        "....bbbbbbbb....",
    ];

    static readonly string[] Drooping =
    [
        "................",
        "................",
        "................",
        ".....ddddddd....",
        "...ddllgdllgdd..",
        "..dllggdddgglgd.",
        "..dggggd.dggggd.",
        "..dgggd.d.dgggd.",
        "...dgd..d..dgd..",
        "....d...d...d...",
        "........d.......",
        "...bbbbbbbbbb...",
        "..bsssssssssob..",
        "..boooooooooob..",
        "...boooooooob...",
        "....bbbbbbbb....",
    ];

    static readonly Dictionary<SproutMood, (string[] Art, Color Dark, Color Leaf, Color Light)> Looks = new()
    {
        [SproutMood.Fresh] = (Upright, Color.FromArgb(0x1F, 0x6B, 0x3A), Color.FromArgb(0x4C, 0xB9, 0x5B), Color.FromArgb(0xA6, 0xE8, 0x7A)),
        [SproutMood.Thirsty] = (Upright, Color.FromArgb(0x8A, 0x52, 0x10), Color.FromArgb(0xF0, 0xA0, 0x2C), Color.FromArgb(0xFF, 0xD8, 0x6B)),
        [SproutMood.Wilting] = (Drooping, Color.FromArgb(0x7D, 0x1B, 0x26), Color.FromArgb(0xE0, 0x43, 0x3F), Color.FromArgb(0xFF, 0x96, 0x85)),
        [SproutMood.Unknown] = (Upright, Color.FromArgb(0x55, 0x5B, 0x66), Color.FromArgb(0x9A, 0xA1, 0xAD), Color.FromArgb(0xCF, 0xD4, 0xDC)),
    };

    public static Icon Create(SproutMood mood, int size)
    {
        using var bitmap = Draw(mood, size);
        var handle = bitmap.GetHicon();
        try
        {
            using var borrowed = Icon.FromHandle(handle);
            return (Icon)borrowed.Clone();
        }
        finally { DestroyIcon(handle); }
    }

    public static Bitmap Draw(SproutMood mood, int size)
    {
        var (art, dark, leaf, light) = Looks[mood];
        using var pixels = new Bitmap(16, 16);
        for (var y = 0; y < 16; y++)
            for (var x = 0; x < 16; x++)
                pixels.SetPixel(x, y, art[y][x] switch
                {
                    'd' => dark,
                    'g' => leaf,
                    'l' => light,
                    'b' => Color.FromArgb(0x4A, 0x2C, 0x1A),
                    's' => Color.FromArgb(0xD9, 0x8B, 0x55),
                    'o' => Color.FromArgb(0xB0, 0x63, 0x36),
                    _ => Color.Transparent,
                });
        var scaled = new Bitmap(size, size);
        using var canvas = Graphics.FromImage(scaled);
        canvas.InterpolationMode = InterpolationMode.NearestNeighbor;
        canvas.PixelOffsetMode = PixelOffsetMode.Half;
        canvas.DrawImage(pixels, 0, 0, size, size);
        return scaled;
    }

    [DllImport("user32.dll")]
    static extern bool DestroyIcon(nint icon);
}
