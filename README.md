# かざしてピンイン

iPhoneのカメラを中国語の文字にかざすと、漢字の上にピンインを表示するWebアプリ。
文字認識（Tesseract.js）とピンイン変換（pinyin-pro）はすべて端末内で動作し、外部にデータを送信しません。

- GitHub Pages で公開し、Safari の「ホーム画面に追加」で使う
- `vendor/` に Tesseract.js 7.0.0（Apache-2.0）、tesseract.js-core、chi_sim / chi_tra 学習データ（Apache-2.0）、pinyin-pro 3.29.5（MIT）を同梱
