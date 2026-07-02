import './style.css'

// HTML要素の取得
const apiKeyInput = document.getElementById('api-key-input');
const folderInput = document.getElementById('folder-input');
const cleanBtn = document.getElementById('clean-btn');
const fileStatus = document.getElementById('file-status');
const aiLoading = document.getElementById('ai-loading');
const loadingText = document.getElementById('loading-text');
const desktopStage = document.getElementById('desktop-stage');
const emptyState = document.getElementById('empty-state');
const progressText = document.getElementById('progress-text');

// 再開機能用の要素
const resumeBanner = document.getElementById('resume-banner');
const remainingCountSpan = document.getElementById('remaining-count');
const resumeBtn = document.getElementById('resume-btn');
const clearResumeBtn = document.getElementById('clear-resume-btn');

// アプリケーションの状態
let loadedFiles = [];
let organizedMapping = {}; // ファイル名 -> カテゴリのマップ
let categories = new Set();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// ── 初期起動時の中断データ復旧チェック ────────────────────
window.addEventListener('DOMContentLoaded', () => {
  checkSuspendedTask();
});

function checkSuspendedTask() {
  const savedFiles = localStorage.getItem('clean_suspended_files');
  if (savedFiles) {
    try {
      const parsed = JSON.parse(savedFiles);
      if (Array.isArray(parsed) && parsed.length > 0) {
        loadedFiles = parsed;
        // 保存されたAPIキーがあれば復元
        const savedApiKey = localStorage.getItem('clean_saved_api_key');
        if (savedApiKey) apiKeyInput.value = savedApiKey;

        // 再開バナーの表示
        remainingCountSpan.textContent = loadedFiles.length;
        resumeBanner.classList.remove('hidden');
      }
    } catch (e) {
      console.error('Failed to parse suspended files from localStorage', e);
      clearSuspendedTask();
    }
  }
}

// 状態クリア
function clearSuspendedTask() {
  localStorage.removeItem('clean_suspended_files');
  localStorage.removeItem('clean_saved_api_key');
  resumeBanner.classList.add('hidden');
}

clearResumeBtn.addEventListener('click', () => {
  clearSuspendedTask();
  fileStatus.textContent = "ファイルが読み込まれていません";
  cleanBtn.disabled = true;
});

resumeBtn.addEventListener('click', () => {
  resumeBanner.classList.add('hidden');
  fileStatus.textContent = `再開データ: ${loadedFiles.length} ファイル`;
  
  // アニメーション用ステージの準備
  emptyState.style.display = 'none';
  renderFileIcons(loadedFiles);
  
  // 処理開始
  startSmartClean();
});

// ── フォルダ選択・読込 ──────────────────────────────
folderInput.addEventListener('change', (e) => {
  // すでに中断データがある場合はクリア
  clearSuspendedTask();

  const files = Array.from(e.target.files);
  if (files.length === 0) return;

  // ファイル名とサイズのリストを生成
  loadedFiles = files.map(file => ({
    name: file.name,
    size: file.size,
    type: file.type
  }));

  fileStatus.textContent = `${loadedFiles.length} ファイルを読み込みました`;
  cleanBtn.disabled = false;

  // アニメーション用ステージのクリアと初期化
  desktopStage.innerHTML = '';
  desktopStage.appendChild(emptyState);
  emptyState.style.display = 'none';

  renderFileIcons(loadedFiles);
});

// ファイルアイコンを画面上にランダム配置して描画
function renderFileIcons(files) {
  // 既存のアイコン（ファイル・フォルダ）があれば一旦クリア
  const icons = desktopStage.querySelectorAll('.file-icon-element, .folder-icon-element');
  icons.forEach(el => el.remove());

  const stageWidth = desktopStage.clientWidth;
  const stageHeight = desktopStage.clientHeight;

  files.forEach(file => {
    const el = document.createElement('div');
    el.className = 'file-icon-element';
    
    // 拡張子に応じた絵文字の判定
    const ext = file.name.split('.').pop().toLowerCase();
    let icon = '📄';
    if (['jpg', 'jpeg', 'png', 'gif', 'svg'].includes(ext)) icon = '🖼️';
    else if (['mp3', 'wav', 'ogg'].includes(ext)) icon = '🎵';
    else if (['mp4', 'mov', 'avi'].includes(ext)) icon = '🎥';
    else if (['zip', 'rar', 'tar', 'gz'].includes(ext)) icon = '📦';
    else if (['js', 'html', 'css', 'py', 'ts', 'json', 'cpp', 'go'].includes(ext)) icon = '💻';
    else if (['pdf', 'docx', 'xlsx', 'pptx', 'txt'].includes(ext)) icon = '📝';

    el.innerHTML = `
      <div class="icon">${icon}</div>
      <div class="label" title="${file.name}">${file.name}</div>
    `;

    // 重なりを避けるためのランダム初期配置
    const x = Math.random() * (stageWidth - 80) + 10;
    const y = Math.random() * (stageHeight - 90) + 10;

    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.dataset.filename = file.name;

    desktopStage.appendChild(el);
  });
}

// ── クリーニング処理開始 ────────────────────────────
cleanBtn.addEventListener('click', () => {
  clearSuspendedTask(); // 新規実行時はクリア
  startSmartClean();
});

async function startSmartClean() {
  const apiKey = apiKeyInput.value.trim();
  cleanBtn.disabled = true;
  folderInput.disabled = true;
  aiLoading.classList.add('visible');
  loadingText.textContent = '🤖 AIがフォルダ内のファイルを分析中...';

  // 進捗情報のセーブ用にAPIキーを退避
  if (apiKey) {
    localStorage.setItem('clean_saved_api_key', apiKey);
  }

  try {
    organizedMapping = {};
    categories.clear();

    // 🌟 トークン制限（TPD/TPM）対策 🌟
    // 大量のファイルを一気に送るとコンテキスト上限やレートリミットに達するため、
    // 100ファイルごとのバッチ（小分け）にスライスして処理を繰り返します。
    const batchSize = 100;
    const filesToProcess = [...loadedFiles]; // コピー
    
    let processedSoFar = 0;
    const totalFiles = filesToProcess.length;

    progressText.textContent = `準備中... (0/${totalFiles})`;

    while (filesToProcess.length > 0) {
      // 100件ずつ切り出し
      const currentBatch = filesToProcess.splice(0, batchSize);
      
      // 進捗保存（クラッシュ・タイムアウト時の中断データ）
      // 残りファイルをlocalStorageに保存
      localStorage.setItem('clean_suspended_files', JSON.stringify([...currentBatch, ...filesToProcess]));

      loadingText.textContent = `🤖 AIがファイルを分析中... (${processedSoFar + currentBatch.length}/${totalFiles})`;

      const batchNames = currentBatch.map(f => f.name);
      
      // APIコールの実行（レート制限時は自動カウントダウン＆リトライ）
      const batchResult = await analyzeFileListWithAIWithRetry(batchNames, apiKey);
      
      // 結果をマッピングに統合
      Object.assign(organizedMapping, batchResult);

      // カテゴリ一覧の更新
      Object.values(batchResult).forEach(cat => categories.add(cat));

      processedSoFar += currentBatch.length;
      progressText.textContent = `AI分析中... (${processedSoFar}/${totalFiles})`;

      // バッチ処理間に少しウェイトを置いてAPI負荷を軽減
      if (filesToProcess.length > 0) {
        await sleep(500);
      }
    }

    // 分析成功のため中断データを削除
    clearSuspendedTask();

    // ステージ上にフォルダを描画
    aiLoading.classList.remove('visible');
    renderFolderIcons();

    // 整理アニメーションの実行
    await runOrganizeAnimation();

  } catch (err) {
    console.error(err);
    alert('AIの分析に失敗しました。APIキーまたはネットワーク状況をご確認ください。\nエラー: ' + err.message);
    aiLoading.classList.remove('visible');
    cleanBtn.disabled = false;
    folderInput.disabled = false;
    
    // エラーが起きた場合は、バナーを更新して再開を促す
    checkSuspendedTask();
  }
}

// ── カテゴリフォルダの描画 ──────────────────────────
function renderFolderIcons() {
  const stageWidth = desktopStage.clientWidth;
  const stageHeight = desktopStage.clientHeight;
  const list = Array.from(categories);
  const count = list.length;

  list.forEach((cat, index) => {
    const el = document.createElement('div');
    el.className = 'folder-icon-element';
    el.innerHTML = `
      <div class="icon">📁</div>
      <div class="label">${cat}</div>
    `;

    // 画面下部に等間隔で配置
    const x = (stageWidth / (count + 1)) * (index + 1) - 40;
    const y = stageHeight - 120;

    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.dataset.category = cat;

    desktopStage.appendChild(el);
  });
}

// ── 整理アニメーション ─────────────────────────────
async function runOrganizeAnimation() {
  const files = Array.from(desktopStage.querySelectorAll('.file-icon-element'));
  const folders = Array.from(desktopStage.querySelectorAll('.folder-icon-element'));

  for (let i = 0; i < files.length; i++) {
    const fileEl = files[i];
    const filename = fileEl.dataset.filename;
    const targetCat = organizedMapping[filename] || 'Others';

    // ターゲットのフォルダ要素を見つける
    const folderEl = folders.find(f => f.dataset.category === targetCat);
    if (!folderEl) continue;

    // フォルダのアクティブ状態演出
    folderEl.classList.add('active');

    // フォルダの中心座標を取得
    const targetX = parseFloat(folderEl.style.left) + 6;
    const targetY = parseFloat(folderEl.style.top) + 6;

    // ファイルを吸い込むようなアニメーション（CSS Transitions）
    fileEl.style.transform = 'scale(0.2)';
    fileEl.style.opacity = '0';
    fileEl.style.left = `${targetX}px`;
    fileEl.style.top = `${targetY}px`;

    progressText.textContent = `整理中: ${i + 1}/${files.length}`;

    // 吸い込み演出用のわずかなディレイ
    await sleep(80);
    folderEl.classList.remove('active');
  }

  progressText.textContent = '🎉 整理が完了しました！';
  cleanBtn.disabled = false;
  folderInput.disabled = false;
}

// ── AIレート制限カウントダウン対応 ─────────────────────
async function analyzeFileListWithAIWithRetry(filenames, apiKey, maxRetries = 3) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await analyzeFileListWithAI(filenames, apiKey);
    } catch (err) {
      // メッセージに "rate limit" の文言が含まれるか判定
      const isRateLimit = /rate limit/i.test(err.message);
      
      if (!isRateLimit || attempt === maxRetries) {
        throw err; // レート制限以外のエラー、または最大リトライ超過時はそのままスロー
      }

      // レート制限の解除待機秒数を抽出（例: "try again in 12.5s" などから抽出）
      const waitSec = parseWaitSeconds(err.message);
      
      // もしあまりにも長い待機時間（例: 1日など）の場合はリトライを諦めてスロー
      if (waitSec > 60) {
        const waitMin = Math.ceil(waitSec / 60);
        throw new Error(`Groqの無料枠制限に達しました。約${waitMin}分後に再度お試しください。`);
      }

      // ユーザーに進捗をカウントダウンで提示
      const countdown = Math.ceil(waitSec) + 2; // 安全マージンとして2秒加算
      for (let s = countdown; s > 0; s--) {
        loadingText.textContent = `⏳ APIレート制限中... 解除まであと ${s} 秒 (試行 ${attempt + 1}/${maxRetries})`;
        await sleep(1000);
      }
    }
  }
}

// エラーテキストから待機時間をパースするヘルパー
function parseWaitSeconds(msg) {
  // 分と秒が混在するケース: "try again in 2m15.4s"
  const minSecMatch = msg.match(/try again in (\d+)m(\d+\.?\d*)s/i);
  if (minSecMatch) {
    return parseInt(minSecMatch[1]) * 60 + parseFloat(minSecMatch[2]);
  }
  // 秒単体: "try again in 12.5s"
  const secMatch = msg.match(/try again in (\d+\.?\d*)s/i);
  if (secMatch) {
    return parseFloat(secMatch[1]);
  }
  return 10; // デフォルト待機
}

// ── Groq APIコール ──────────────────────────────────────────
async function analyzeFileListWithAI(filenames, apiKey) {
  // デモモード（APIキー未入力または「demo」の場合）
  if (!apiKey || apiKey.toLowerCase() === 'demo') {
    return new Promise(resolve => setTimeout(() => {
      const mockResult = {};
      filenames.forEach(name => {
        const ext = name.split('.').pop().toLowerCase();
        let cat = 'Others';
        if (['jpg', 'jpeg', 'png', 'gif', 'svg'].includes(ext)) cat = 'Images';
        else if (['mp3', 'wav', 'mp4', 'mov'].includes(ext)) cat = 'Media';
        else if (['zip', 'rar', 'gz'].includes(ext)) cat = 'Archives';
        else if (['js', 'html', 'css', 'py', 'json'].includes(ext)) cat = 'Codes';
        else if (['pdf', 'docx', 'xlsx', 'txt'].includes(ext)) cat = 'Documents';
        mockResult[name] = cat;
      });
      resolve(mockResult);
    }, 1500));
  }

  // セキュリティ対策：APIヘッダーインジェクション防止のためのチェック
  if (!/^[\x20-\x7E]+$/.test(apiKey)) {
    throw new Error('APIキーに無効な文字が含まれています。');
  }

  const systemPrompt = `You are a precise folder organizing AI.
Given a list of file names, categorize each file into one of the following logical folders: "Documents", "Images", "Media", "Codes", "Archives", or "Others".

Your response MUST be a single raw JSON object mapping each filename to its folder name, with no markdown formatting, no conversational text, and no code blocks.

Example:
{"file1.txt": "Documents", "photo.jpg": "Images"}`;

  const userPrompt = JSON.stringify(filenames);

  // Vite開発サーバーの中継プロキシ（CORS回避用）を叩く
  const response = await fetch('/api/groq/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error?.message || 'API request failed');
  }

  const data = await response.json();
  const content = data.choices[0].message.content.trim();

  try {
    // markdownのコードブロックで囲まれてしまっている場合はトリム
    let cleanJson = content;
    if (cleanJson.startsWith('```')) {
      cleanJson = cleanJson.replace(/^```[a-zA-Z0-9]*\n/, '').replace(/\n```$/, '').trim();
    }
    return JSON.parse(cleanJson);
  } catch (e) {
    console.error('Failed to parse JSON from AI response:', content);
    throw new Error('AIが有効なJSONフォーマットを返しませんでした。');
  }
}
