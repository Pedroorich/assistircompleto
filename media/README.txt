Vídeo de prova (mini VSL vertical 9:16).

Arquivo usado no site: vsl.mp4
Formato: MP4 (H.264 + AAC) — toca em qualquer celular/navegador.
Resolução: 720x1280, ~16 MB, duração ~2:46.
Pôster: assets/vsl-poster.jpg

Fonte original (fora do deploy): pasta "video site/video doom.MOV".
Se trocar o vídeo, recomprima com faststart para carregar rápido:

ffmpeg -i "video site/video doom.MOV" -vf "scale=720:1280:flags=lanczos" ^
  -c:v libx264 -preset medium -crf 27 -profile:v high -pix_fmt yuv420p ^
  -c:a aac -b:a 128k -movflags +faststart media/vsl.mp4

O mesmo arquivo é usado no bloco abaixo do botão principal e na seção "Prova real".
