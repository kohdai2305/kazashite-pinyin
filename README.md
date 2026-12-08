# クロード翻訳（旧 かざしてピンイン）

カメラをかざすとリアルタイムでピンインを表示し、そのまま Claude で翻訳・単語解説（台湾／大陸の比較つき）・単語帳・復習テストまでできる Web アプリ。

- カメラの文字認識（PaddleOCR PP-OCRv4 を ONNX Runtime Web で実行）とピンイン変換（pinyin-pro）は端末内で動作し、外部にデータを送信しません。
- 翻訳・解説・写真の読み取りは、利用者が設定画面に入れた自分の Anthropic API キーで api.anthropic.com を直接呼び出します。キーと単語帳は端末の localStorage にだけ保存されます。

- GitHub Pages で公開し、Safari の「ホーム画面に追加」で使う
- `vendor/paddle/gocr.js` は @gutenye/ocr-browser 1.4.9（MIT）、onnxruntime-web 1.31.1（MIT）、opencv-js（Apache-2.0）、opencc-js 1.4.2（MIT/Apache-2.0）を1ファイルにまとめたもの
- `vendor/paddle/*.onnx` と `ppocr_keys_v1.txt` は PaddleOCR（Apache-2.0）の PP-OCRv4 中国語モデル（@gutenye/ocr-models 1.4.2 より）
- `vendor/pinyin-pro.js` は pinyin-pro 3.29.5（MIT）
- `vendor/anthropic.js` は @anthropic-ai/sdk 1.18.0（MIT）をブラウザ用に1ファイルにまとめたもの
