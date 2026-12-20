# World Aquarium

**macOS 1.4.2 · Web S2**　只觀察，不干預。在同一段亞馬遜河景中，觀察魚群游動、覓食、捕食、成長、繁殖、遷徙和死亡。

![World Aquarium 河段全景](docs/river.png)

畫面使用 11 種魚的獨立網格，隨日夜與水位改變。全景最多顯示 42 尾；畫外的深水區仍參與生態運算。沒有玩家投食、放魚或自動補魚功能。這是生態模擬，不是野外定量預測。

## 快速開始

### 只想使用桌布

如果已有世界服務，**不必安裝 Docker 或執行檔**。把下列網址的 HOST 換成服務主機的區網 IP；在同一台機器上則可用 localhost。

- 桌布：`http://HOST:8878/wallpaper/`
- 連線檢查：`http://HOST:8878/health`

**Windows · Steam Wallpaper Engine**：在「開啟桌布」選「從連結開啟桌布」，貼上桌布網址。這是 WebGL 2 網頁，不是影片串流。也可下載並解壓本倉庫，匯入 [client/dist](client/dist) 的 Web 專案（入口是 index.html，設定在 project.json）。本機檔案預設連到本機服務；跨機請把「世界服務 URL」改成 `http://HOST:8878`，不含 /wallpaper/。如果宿主限制本機檔案跨來源存取，請改用網址版。

**macOS**：用支援 WebGL 2 的網頁桌布宿主（例如 Plash）載入同一網址，或自行建置下方的 Metal 原生桌布。兩種方式選一種即可，避免兩層同時運行。

**自動進食特寫預設關閉**，不影響手動重播或捕食。macOS 在選單列魚圖示勾選「自動進食特寫」。Web 的按鈕平常隱藏，將滑鼠移到右下角或輕觸該區即可顯示；移開或閒置 3 秒後收起。各裝置分別記憶偏好，若宿主禁止儲存則只在本次有效。網址末尾加 `#feed-on` 或 `#feed-off` 可指定載入時的狀態。

點魚跟隨，再點一次回全景。Web 可按 **F** 重播最近進食、**R** 重播捕食、**Esc** 停止、**S** 切換狀態。若宿主不轉送鍵盤事件，使用畫面按鈕；原生版用選單列魚圖示。重播只在有對應紀錄時可用。

### 自行架設世界服務

需要 Docker 與 Compose v2。從倉庫根目錄執行：

```sh
docker compose -p world-aquarium-v7 -f ecology-v7/desktop_app/docker-compose.yml up --build -d --wait
```

開啟 [本機桌布](http://localhost:8878/wallpaper/)。內附已建置的 Web 檔，無需先執行 npm。世界存入 Docker 命名卷；同名專案會沿用既有進度。另開測試世界時請換專案名稱及主機埠。請勿以 down -v 刪除仍需保留的卷。

**限可信區網**：Compose 在所有 IPv4 介面發布 TCP 8878，沒有帳號驗證或 TLS。任何可達主機都能讀取資料，請勿將此埠轉發至公網。Compose 已啟用唯讀模式，不要把測試用的可寫服務直接對外開放。

## 運作方式

- R2 權威服務以 seed 42、SC-O 開始。12 倍速：現實 5 秒是生態 1 分鐘，每 7,200 秒結算一日。兩端共用魚位、方向、擺尾及重演排程；不同視角、長寬比與網路延遲會影響觀感。
- 進食特寫長 2.5 秒；捕食重演有追逐、突襲與吞入。自然死亡以死因標記顯示 4 秒，最後 2 秒淡出，追蹤對象確認死亡後回全景。動作是已發生事件的視覺重建，不是引擎逐幀量測的路徑。
- 桌布只讀取 /state、/motion、/events/visual。斷線時凍結魚位，重連不補播已過事件。新世界可能暫時沒有可重播事件。
- [R2 規則資料](ecology-v7/desktop_app/ecology-plan-v3/ECOLOGY-PLAN-v3.2-r2.md) 是引擎執行時以 SHA-256 核對的輸入，保留原始位元組；其中舊稿連結不屬於執行依賴。魚體量測及來源見 [measurements.json](ecology-v7/wallpaper/art_refs/measurements.json)。

## 從原始碼建置

原生版需要 macOS 13 以上、Xcode 與 Metal 工具鏈、Python 3、Blender（驗證環境為 5.2.2 LTS）。預設 Blender 位於 /Applications，可用 BLENDER 指定執行檔。

```sh
cd ecology-v7/wallpaper
./build.sh --export
./run_wallpaper.command
```

建置結果位於 .build/World Aquarium Wallpaper.app。啟動腳本優先開啟已安裝版；如要安裝本次建置，先執行 ./install.sh，會保留原版備份。簽章為本機 ad hoc，非 Apple 公證發行版。原生版預設連本機 8878，可用 --server 指定其他主機。

重新打包 Web 桌布須先建置上面的網格，再使用 Node.js 24，從倉庫根目錄執行：

```sh
cd client
npm ci
npm run build
npm test
```

打包時會啟動隔離的本機初始世界，不讀取正式存檔。輸出為 client/dist；若更新場景，請將重新生成的 .build/river.clearance 同步至 ecology-v7/desktop_app/ 再重建容器。打包依賴授權見 [noble-hashes](client/LICENSE-noble-hashes.txt)。

## 驗證

從根目錄執行引擎測試與事件回放（journal 路徑須是新檔案）：

```sh
cd ecology-v7/desktop_app/r2-engine
node --test *.test.mjs
node cli.mjs run 10 SC-O 42 sample.jsonl
node cli.mjs replay sample.jsonl
```

**1.4.2 測試注意事項**：原有 Web 測試仍假設進食會自動播放。直接執行 `npm test` 為 2/3 通過；`visual.test.mjs:126` 預期事件 `26:1`，新版預設關閉時不會播放。另以開啟偏好的環境執行相同測試為 3/3 通過。

1.4.1 整合實測：同機 Metal 和 Chromium WebGL 跨第 46 至 47 生態日，確認追蹤回景、飢餓死亡標記及進食重演。首次觀測時間差分別為 0 與 572 毫秒，並非跨機零延遲保證。不同電腦的 Wallpaper Engine、Plash 色彩與流暢度仍需在目標裝置校驗。公開版本不含世界存檔、舊部署腳本、驗收原始日誌或私人環境設定。
