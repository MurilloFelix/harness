// O ícone do quadro (o mesmo desenho do `cli/web/favicon.svg`): o fundo escuro e três colunas.
// Desenhado aqui, sem arquivo de imagem: o build.rs gera o .ico do executável com ele, e o
// app usa o mesmo desenho na janela e na bandeja.

// (x, y, largura, altura, raio, cor), num quadrado de 32 unidades; o de cima vence.
const SHAPES: [(f32, f32, f32, f32, f32, [u8; 3]); 4] = [
    (0.0, 0.0, 32.0, 32.0, 7.0, [0x19, 0x1c, 0x20]),
    (6.0, 7.0, 8.0, 18.0, 2.0, [0x7a, 0xa2, 0xff]),
    (18.0, 7.0, 8.0, 10.0, 2.0, [0xf2, 0xb8, 0x4b]),
    (18.0, 20.0, 8.0, 5.0, 2.0, [0x5f, 0xcf, 0x8a]),
];

const SAMPLES: u32 = 4;

/// RGBA de `size` x `size`, com borda suave (4 x 4 amostras por pixel).
pub fn rgba(size: u32) -> Vec<u8> {
    let scale = size as f32 / 32.0;
    let mut out = vec![0u8; (size * size * 4) as usize];
    for y in 0..size {
        for x in 0..size {
            let (mut red, mut green, mut blue, mut hits) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);
            for sy in 0..SAMPLES {
                for sx in 0..SAMPLES {
                    let px = (x as f32 + (sx as f32 + 0.5) / SAMPLES as f32) / scale;
                    let py = (y as f32 + (sy as f32 + 0.5) / SAMPLES as f32) / scale;
                    let color = SHAPES
                        .iter()
                        .rev()
                        .find(|&&(sx0, sy0, w, h, r, _)| inside(px, py, sx0, sy0, w, h, r))
                        .map(|shape| shape.5);
                    if let Some([r, g, b]) = color {
                        red += r as f32;
                        green += g as f32;
                        blue += b as f32;
                        hits += 1.0;
                    }
                }
            }
            if hits > 0.0 {
                let i = ((y * size + x) * 4) as usize;
                out[i] = (red / hits).round() as u8;
                out[i + 1] = (green / hits).round() as u8;
                out[i + 2] = (blue / hits).round() as u8;
                out[i + 3] = (hits / (SAMPLES * SAMPLES) as f32 * 255.0).round() as u8;
            }
        }
    }
    out
}

fn inside(px: f32, py: f32, x: f32, y: f32, w: f32, h: f32, r: f32) -> bool {
    if px < x || py < y || px > x + w || py > y + h {
        return false;
    }
    let dx = px - px.clamp(x + r, x + w - r);
    let dy = py - py.clamp(y + r, y + h - r);
    dx * dx + dy * dy <= r * r
}
