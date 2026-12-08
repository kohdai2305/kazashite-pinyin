# かざしてピンイン

iPhoneのカメラを中国語の文字にかざすと、漢字の上にピンインを表示するWebアプリ。
文字認識（PaddleOCR PP-OCRv4 を ONNX Runtime Web で実行）とピンイン変換（pinyin-pro）はすべて端末内で動作し、外部にデータを送信しません。

- GitHub Pages で公開し、Safari の「ホーム画面に追加」で使う
- `vendor/paddle/gocr.js` は @gutenye/ocr-browser 1.4.9（MIT）、onnxruntime-web 1.31.1（MIT）、opencv-js（Apache-2.0）、opencc-js 1.4.2（MIT/Apache-2.0）を1ファイルにまとめたもの
- `vendor/paddle/*.onnx` と `ppocr_keys_v1.txt` は PaddleOCR（Apache-2.0）の PP-OCRv4 中国語モデル（@gutenye/ocr-models 1.4.2 より）
- `vendor/pinyin-pro.js` は pinyin-pro 3.29.5（MIT）
