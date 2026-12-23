# クロード翻訳（旧 かざしてピンイン）

カメラをかざすとリアルタイムでピンインを表示し、そのまま Claude で翻訳・単語解説（台湾／大陸の比較つき）・単語帳・復習テストまでできる Web アプリ。

- カメラの文字認識（PaddleOCR PP-OCRv4 を ONNX Runtime Web で実行）とピンイン変換（pinyin-pro）は端末内で動作し、外部にデータを送信しません。
- 翻訳・解説・写真の読み取りは、利用者が設定画面に入れた自分の Anthropic API キーで api.anthropic.com を直接呼び出します。キーと単語帳は端末の localStorage にだけ保存されます。

- GitHub Pages で公開し、Safari の「ホーム画面に追加」で使う
- `vendor/paddle/gocr.js` は @gutenye/ocr-browser 1.4.9（MIT）、onnxruntime-web 1.31.1（MIT）、opencv-js（Apache-2.0）、opencc-js 1.4.2（MIT/Apache-2.0）を1ファイルにまとめたもの
- `vendor/paddle/*.onnx` と `ppocr_keys_v1.txt` は PaddleOCR（Apache-2.0）の PP-OCRv4 中国語モデル（@gutenye/ocr-models 1.4.2 より）
- `vendor/pinyin-pro.js` は pinyin-pro 3.29.5（MIT）
- `vendor/anthropic.js` は @anthropic-ai/sdk 1.18.0（MIT）をブラウザ用に1ファイルにまとめたもの

## 耳でクロード（`player/`）

iPhone の「ファイル」アプリにある音声を再生しながら、文字起こしを同時に表示し、訳・解説を付ける音楽プレーヤー。

- 音声はフォルダのファイルをそのまま再生する。設定でアプリ内への保存も選べる
- 文字起こしは Whisper を端末内で実行し、音声は外部に送信しない。結果と解説は端末の IndexedDB に保存する
- 解説は Claude API（キーと単語帳はクロード翻訳と共通）。キーがないときは依頼文をコピーして claude.ai で作り、返答を取り込む
- `vendor/whisper/transformers.js` は @huggingface/transformers 4.3.2（Apache-2.0）と onnxruntime-web 1.31.1（MIT）の WASM 版を esbuild で1ファイルにまとめたもの。wasm 本体は `vendor/paddle/` と共用
- `vendor/whisper/base/` は onnx-community/whisper-base（Apache-2.0）の int8 版。「高精度」を選んだときだけ Xenova/whisper-small を huggingface.co から読み込む
- 中国語・広東語は `player/zh-worker.js` が SenseVoice で文字起こしする。歌に強くするため、元の速さ・0.88倍・1.12倍の3通りで聞いて文字ごとに多数決を取る
- `vendor/sensevoice/` は FunAudioLLM / Alibaba Group の SenseVoiceSmall（FunASR Model License、同梱の `MODEL_LICENSE`）。k2-fsa/sherpa-onnx が配布する int8 ONNX 版（2024-07-17）の重みを3つに分割し、語彙と正規化の値を `meta.json` に移したもの
- `vendor/sensevoice/ort.wasm.min.mjs` は onnxruntime-web 1.31.1（MIT）、`opencc.js` は opencc-js 1.4.2（MIT/Apache-2.0）
- 中国語は続けて `player/zh2-worker.js` が別系統のモデル（Zipformer CTC）で聞き直し、2つの結果を文字ごとの確信度で合わせる。このときは速さを変えた3通りは使わない。手元の1443字で誤りは 16.3% から 6.6% に減った。メモリを抑えるため2つのモデルは順番に動かす。共通の処理は `player/zh-common.js`
- `vendor/zipformer/` は k2-fsa/sherpa-onnx が配布する `sherpa-onnx-zipformer-ctc-zh-int8-2025-07-03` の重みを4つに分割し、語彙をバイト列の `tokens.json` にしたもの。学習元の icefall は Apache-2.0（同梱の `LICENSE`）。配布物の中に重み自体のライセンスの記載はない
- 字体（簡体・繁体）は表示するときに opencc-js で切り替える。保存した文は変えない。設定 `kz.lang` はクロード翻訳と共通
- 中国語の行の語を押すと、端末内の辞書 `vendor/dict/zh-ja-1.txt` で意味を出す。語の区切りは単語の頻度から決める。API キーがあるときは、その文での意味を Claude に聞ける（曲名・アーティスト名と前後3行を送る）
- `vendor/dict/` は CC-CEDICT・JMdict・日本語 WordNet・Chinese Open WordNet・jieba の頻度から `build.py` で作った中日辞書（CC BY-SA 4.0、同梱の `LICENSE`）。よく出る約3500語の日本語訳は `hand.txt` に手書きし、ほかは英語の意味が一致する日本語を自動で選ぶ。確度が低い語は英語だけを出す。中身を変えたらファイル名の番号を上げる
- 既にある `vendor/` のファイルの中身を変えたら `player/sw.js` の `NAME` の番号を上げる（端末に保存したモデルも読み直しになるので、できればファイル名のほうを変える）

## 株でクロード（`trade/`）

チャート・ニュース・模擬取引・Claude の分析を1つの画面にまとめた Web アプリ。

- キーがなくても、架空の会社のデモ相場で全体を試せる（Claude の分析だけは Anthropic API キーが必要。クロード翻訳と共通）
- 実際の株価は Twelve Data、米国株のニュースは Finnhub から、利用者が設定に入れた自分のキーで直接取得する。対象の市場と遅延は各社のプランによる
- 取引は模擬だけで、実際の注文は出ない。現物のみ、手数料・税金は計算しない。指値と逆指値はアプリを開いている間だけ約定を判定する
- 株は「保有株・周辺株・関心のある株」に分けて登録する。保有株は株数と平均取得単価から評価損益を出す。証券コードだけなら株価のキーなしで登録できる
- 周辺株の候補は Claude の知識から出す（登録した株のコードと名前を送る）。「登録した株を点検」は、登録したすべての株の株数と取得単価も送る
- 分析を頼むと、表示中の四本値・指標・ニュース見出し・表示中の株の保有数と取得単価・模擬取引の保有が api.anthropic.com に送られる
- キー・線・模擬取引の記録は端末の localStorage にだけ保存する
- `core.js` は指標・デモ相場・模擬取引の計算。テストは `node --test trade/core.test.js`
- `vendor/lightweight-charts.js` は TradingView の Lightweight Charts 5.4.0（Apache-2.0）。ライセンスの条件なのでチャート左下のロゴは消さない
