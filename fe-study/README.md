# 情報処理 過去問ノート（基本情報・応用情報）

基本情報技術者試験（FE）と応用情報技術者試験（AP）の過去問題を1問ずつ解いて、解説を読める学習アプリです。
画面上部のスイッチで試験区分を切り替えます。
ビルド不要の静的サイトで、`index.html` をブラウザーで開けば動きます。

- 基本情報：平成21年度春期〜令和元年度秋期の午前試験（22回・各80問）と、令和5〜8年度の科目A公開問題（各20問）の計1,840問
- 応用情報：平成27年度秋期〜令和7年度秋期の午前試験（直近20回・各80問）の計1,600問
- 出題：試験回別／分野別（テクノロジ・マネジメント・ストラテジと23の中分類）／ランダム／未解答／間違えた問題の復習
- 解答の記録はブラウザーの localStorage に保存（端末間の同期なし）

## データの出どころ

| 内容 | 出どころ |
| --- | --- |
| 問題文（画像）・正解 | [IPA 過去問題](https://www.ipa.go.jp/shiken/mondai-kaiotu/index.html) のPDFから `tools/build_data.py` で生成 |
| 解説・分野の細分類 | 本アプリ独自に作成（`data/src/*.json`）。他サイトの解説は転載していません |
| 「過去問道場で見る」 | [基本情報技術者試験ドットコム](https://www.fe-siken.com/)・[応用情報技術者試験ドットコム](https://www.ap-siken.com/) の該当ページへのリンクのみ |

IPAは公表している試験問題について、許諾・使用料なしでの使用を認めています（出典の明記など、IPAサイトの留意点に従ってください）。
基本情報の令和2〜4年度はCBT方式への移行により問題が公開されていません。
G検定・E資格（JDLA）やMicrosoft認定試験（PL-900など）は試験問題が公開されていないため収録していません。

## データの作り直し

```sh
pip install pypdfium2 pdfplumber pillow numpy   # ほかに poppler の pdftotext が必要
python3 tools/build_data.py            # IPAからPDFを取得し data/index.js と data/img/ を生成
python3 tools/merge_explanations.py    # data/src/*.json から data/exp/ と data/meta.js を生成
```

平成21〜令和元年度のPDFはスキャン画像なので、行頭の「問」の字形を検出して問題ごとに切り出しています（`tools/segment.py`）。
解説を直すときは `data/src/` のJSONを編集して `merge_explanations.py` を実行します。
