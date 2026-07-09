import './style.css'

// HTML要素の取得
const apiKeyInput = document.getElementById('api-key-input');
const folderInput = document.getElementById('folder-input');
const fileStatus = document.getElementById('file-status');
const fileListBox = document.getElementById('file-list');
const promptInput = document.getElementById('prompt-input');
const processBtn = document.getElementById('process-btn');
const organizeBtn = document.getElementById('organize-btn');
const applyPhysBtn = document.getElementById('apply-phys-btn');
const downloadBtn = document.getElementById('download-btn');
const aiLoading = document.getElementById('ai-loading');
const loadingText = document.getElementById('loading-text');
const beforeText = document.getElementById('before-text');
const afterText = document.getElementById('after-text');
const presetBtns = document.querySelectorAll('.preset-btn');
const desktopAppBanner = document.getElementById('desktop-app-banner');

// 状態管理
const isElectron = typeof window.electronAPI !== 'undefined';
let currentFolderPath = ''; // 現在選択されているフォルダの絶対パス (Electron専用)
let allFiles = [];          // 読み込まれたテキストファイル一覧
let selectedFile = null;      // 現在選択中のファイルオブジェクト
let fileContent = '';        // 選択中ファイルの中身（Before）
let processedContent = '';     // AI処理後の結果（After）
let organizeMapping = null;   // AIが決めたフォルダ振り分け設定 [ { filename, folder } ]

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Electronアプリ環境では警告バナーとインストールリンクを隠す
if (isElectron && desktopAppBanner) {
  desktopAppBanner.classList.add('hidden');
}

// ── ファイルリスト（エクスプローラー）の描画 ────────────────────
function renderFileList() {
  fileListBox.innerHTML = '';
  
  if (allFiles.length === 0) {
    fileListBox.innerHTML = '<div class="empty-list-text">フォルダ内に読み込み可能なテキストファイル（.txt, .js, .md等）がありません。</div>';
    return;
  }

  allFiles.forEach((file, index) => {
    const el = document.createElement('div');
    el.className = 'file-item';
    
    // 表示用に親フォルダ名を除いて表示
    let displayPath = file.relativePath || file.name;
    
    el.textContent = displayPath;
    el.dataset.index = index;

    if (selectedFile && (selectedFile.relativePath || selectedFile.name) === (file.relativePath || file.name)) {
      el.classList.add('active');
    }

    el.addEventListener('click', () => {
      document.querySelectorAll('.file-item').forEach(item => item.classList.remove('active'));
      el.classList.add('active');
      loadSelectedFile(file);
    });

    fileListBox.appendChild(el);
  });
}

// ── 選択されたファイル内容の読み込み ──────────────────────────
function loadSelectedFile(file) {
  selectedFile = file;
  
  const reader = new FileReader();
  reader.onload = (e) => {
    fileContent = e.target.result;
    beforeText.value = fileContent;
    processBtn.disabled = false;
    downloadBtn.disabled = true;
    afterText.value = '';
    processedContent = '';
    organizeMapping = null;
    applyPhysBtn.disabled = true;
  };
  
  if (file instanceof File) {
    reader.readAsText(file);
  }
}

// ── フォルダ選択・読み込み処理 ────────────────────────────────
const hiddenFolderInput = document.getElementById('folder-input');

function processSelectedFiles(filesList) {
  const allowedExts = new Set(['txt', 'md', 'js', 'ts', 'html', 'css', 'json', 'py', 'csv', 'yaml', 'yml', 'config', 'ini', 'sql', 'xml', 'sh', 'bat']);
  
  allFiles = filesList.filter(file => {
    const ext = file.name.split('.').pop().toLowerCase();
    return allowedExts.has(ext) || file.type.startsWith('text/');
  });

  allFiles.forEach(file => {
    let relPath = file.webkitRelativePath || file.name;
    const parts = relPath.split('/');
    if (parts.length > 1) {
      file.relativePath = parts.slice(1).join('/');
    } else {
      file.relativePath = file.name;
    }
  });

  selectedFile = null;
  fileContent = '';
  processedContent = '';
  beforeText.value = '';
  afterText.value = '';
  processBtn.disabled = true;
  organizeBtn.disabled = allFiles.length === 0;
  applyPhysBtn.disabled = true;
  downloadBtn.disabled = true;

  if (allFiles.length === 0) {
    fileStatus.textContent = "テキストファイルが見つかりません";
    fileListBox.innerHTML = '<div class="empty-list-text">フォルダ内に読み込み可能なテキストファイルがありませんでした。</div>';
    return;
  }

  fileStatus.textContent = `📁 ${allFiles.length}個のファイルを読み込みました`;
  renderFileList();
}

document.querySelector('.folder-btn').addEventListener('click', async (e) => {
  if (isElectron) {
    try {
      const result = await window.electronAPI.selectFolder();
      if (result) {
        currentFolderPath = result.folderPath;
        hiddenFolderInput.click();
      }
    } catch (err) {
      console.error('Electron folder selection failed:', err);
      hiddenFolderInput.click();
    }
  } else {
    hiddenFolderInput.click();
  }
});

hiddenFolderInput.addEventListener('change', (e) => {
  const files = Array.from(e.target.files);
  if (files.length > 0) {
    processSelectedFiles(files);
  }
});

// ── プリセットボタン イベント登録 ───────────────────────────
presetBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    promptInput.value = btn.dataset.prompt;
    promptInput.focus();
  });
});

// ── ① AI処理実行 (ファイル中身編集) ──────────────────────────
processBtn.addEventListener('click', async () => {
  if (!selectedFile || !fileContent) return;
  
  const apiKey = apiKeyInput.value.trim();
  const instruction = promptInput.value.trim() || 'コンテンツの最適化を行ってください。';
  
  processBtn.disabled = true;
  downloadBtn.disabled = true;
  aiLoading.classList.add('visible');
  loadingText.textContent = '🤖 AIがコンテンツを処理中...';
  
  try {
    const result = await analyzeContentWithAI(selectedFile.name, fileContent, instruction, apiKey);
    processedContent = result;
    afterText.value = processedContent;
    downloadBtn.disabled = false;
    organizeMapping = null;
    applyPhysBtn.disabled = true;
  } catch (err) {
    console.error(err);
    alert('AIの処理に失敗しました: ' + err.message);
  } finally {
    aiLoading.classList.remove('visible');
    processBtn.disabled = false;
  }
});

// ── ② AIフォルダ自動振り分け判断 (Analyze & Organize) ─────────
organizeBtn.addEventListener('click', async () => {
  if (allFiles.length === 0) return;
  
  const apiKey = apiKeyInput.value.trim();
  
  organizeBtn.disabled = true;
  aiLoading.classList.add('visible');
  loadingText.textContent = '📁 AIがファイル名一覧から最適なフォルダ分けを判断中...';
  
  try {
    const filenames = allFiles.map(f => f.relativePath || f.name);
    const result = await askAIToOrganize(filenames, apiKey);
    
    processedContent = JSON.stringify(result, null, 2);
    afterText.value = processedContent;
    
    organizeMapping = result;
    downloadBtn.disabled = false;
    
    if (isElectron && currentFolderPath) {
      applyPhysBtn.disabled = false;
    }
  } catch (err) {
    console.error(err);
    alert('自動振り分け判断に失敗しました: ' + err.message);
  } finally {
    aiLoading.classList.remove('visible');
    organizeBtn.disabled = false;
  }
});

// ── ③ 実フォルダの物理整理実行 (Apply Physical Organize) ───────
applyPhysBtn.addEventListener('click', async () => {
  if (!organizeMapping || !currentFolderPath || !isElectron) return;
  
  const confirmOrganize = confirm(`警告: 選択されたフォルダ\n"${currentFolderPath}"\n内のファイルを、AIの振り分けルールに従って実際に移動（フォルダ整理）します。よろしいですか？`);
  if (!confirmOrganize) return;
  
  applyPhysBtn.disabled = true;
  aiLoading.classList.add('visible');
  loadingText.textContent = '⚙️ PC内のフォルダを自動整理（ファイル移動）中...';
  
  try {
    const result = await window.electronAPI.organizeFiles(currentFolderPath, organizeMapping);
    if (result && result.success) {
      alert('フォルダの物理的な自動整理が完了しました！');
      
      const scanResult = await window.electronAPI.scanFolder(currentFolderPath);
      if (scanResult && scanResult.files) {
        allFiles = scanResult.files;
        allFiles.forEach(file => {
          file.relativePath = file.relativePath || file.name;
        });
        
        selectedFile = null;
        fileContent = '';
        processedContent = '';
        beforeText.value = 'フォルダの整理が完了しました。ファイルが移動されています。';
        afterText.value = '';
        processBtn.disabled = true;
        organizeBtn.disabled = allFiles.length === 0;
        applyPhysBtn.disabled = true;
        downloadBtn.disabled = true;
        
        renderFileList();
      }
    } else {
      alert('整理中にエラーが発生しました: ' + (result.error || '不明なエラー'));
    }
  } catch (err) {
    console.error(err);
    alert('物理整理処理に失敗しました: ' + err.message);
  } finally {
    aiLoading.classList.remove('visible');
    applyPhysBtn.disabled = false;
  }
});

// ── 保存・ダウンロード ──────────────────────────────────────
downloadBtn.addEventListener('click', () => {
  if (!processedContent) return;
  
  const blob = new Blob([processedContent], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  
  a.href = url;
  if (organizeMapping) {
    a.download = 'organize_rules.json';
  } else if (selectedFile) {
    a.download = 'edited_' + selectedFile.name;
  } else {
    a.download = 'ai_output.txt';
  }
  
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
});

// ── AI分析＆プロンプト最適化 ──────────────────────────────────
async function analyzeContentWithAI(filename, content, instruction, apiKey) {
  if (!apiKey || apiKey.toLowerCase() === 'demo') {
    return new Promise(resolve => setTimeout(() => {
      if (instruction.includes('要約')) {
        resolve(`【デモ要約結果 - ${filename}】\n\n・ファイルの読み込みと表示が完了しました。\n・指示に従って、AIがファイルの要約を箇条書きで生成します。\n・元のファイルサイズ: ${(content.length / 1024).toFixed(3)} KB / 文字数: ${content.length}文字。`);
      } else if (instruction.includes('翻訳') || instruction.includes('英語')) {
        resolve(`// Demo Translation of ${filename}\n// Instruction: ${instruction}\n\n[Translation Preview]\nThis is a mock translation result in demo mode.\nPlease provide your actual Groq API Key to test live translations with llama-3.3.`);
      } else if (instruction.includes('校正') || instruction.includes('誤字')) {
        resolve(`// デモ校正済み - ${filename}\n\n${content.replace(/です/g, 'です(校正済)')}`);
      } else {
        resolve(`/* Optimized by AI (Demo Mode) */\n/* File: ${filename} */\n/* Instruction: ${instruction} */\n\n${content}`);
      }
    }, 2000));
  }
  
  return await callGroqAPIWithRetry(filename, content, instruction, apiKey);
}

// ── AI自動振り分け判断ロジック ──────────────────────────────
async function askAIToOrganize(filenames, apiKey) {
  if (!apiKey || apiKey.toLowerCase() === 'demo') {
    return new Promise(resolve => setTimeout(() => {
      resolve(filenames.map(name => {
        const ext = name.split('.').pop().toLowerCase();
        let folder = 'Others';
        if (['js', 'ts', 'html', 'css', 'json'].includes(ext)) folder = 'SourceCodes';
        else if (['txt', 'md', 'pdf', 'csv'].includes(ext)) folder = 'Documents';
        else if (['png', 'jpg', 'jpeg', 'gif', 'svg'].includes(ext)) folder = 'Images';
        return { filename: name, folder: folder };
      }));
    }, 2000));
  }

  const prompt = `You are a smart file organizer.
Below is the list of relative file paths loaded from a folder:
${JSON.stringify(filenames)}

Please analyze these file names and paths, and determine the optimal subfolder structure to categorize them.
Create logical categories (e.g., "Documents", "Images", "SourceCodes", "Styles", "Scripts", "Archive", "Config" etc.) depending on the extensions and names of the files.

CRITICAL RULES:
- Categorize EVERY file in the list. Do not omit any.
- The "filename" in the output must match the input file path EXACTLY.
- The "folder" must be a clean, simple folder name in English (e.g., "Documents", "Images", "Projects" etc.).

Respond ONLY with a JSON array of objects in this exact format, with no markdown code blocks and no other conversational text:
[
  {"filename": "...", "folder": "..."}
]`;

  for (let attempt = 0; attempt <= 3; attempt++) {
    try {
      const response = await fetch(`https://api.groq.com/openai/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          messages: [{ role: 'user', content: prompt }]
        })
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error?.message || 'API Request failed');
      }

      const data = await response.json();
      let text = data.choices[0].message.content.trim();
      
      if (text.startsWith('```')) {
        text = text.replace(/^```[a-zA-Z0-9]*\n/, '').replace(/\n```$/, '').trim();
      }
      
      return JSON.parse(text);
    } catch (err) {
      const isRateLimit = /rate limit/i.test(err.message);
      if (!isRateLimit || attempt >= 3) {
        throw err;
      }
      
      const waitSec = parseGroqWaitSeconds(err.message);
      const countdown = Math.ceil(waitSec) + 2;
      for (let s = countdown; s > 0; s--) {
        loadingText.textContent = `⏳ レート制限中... ${s}秒後にリトライ (試行${attempt + 1}/3)`;
        await sleep(1000);
      }
    }
  }
}

// ── レート制限カウントダウン付きリトライ ───────────────────────
async function callGroqAPIWithRetry(filename, content, instruction, apiKey, maxRetries = 3) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await callGroqAPI(filename, content, instruction, apiKey);
    } catch (err) {
      const isRateLimit = /rate limit/i.test(err.message);
      if (!isRateLimit || attempt >= maxRetries) {
        throw err;
      }
      
      const waitSec = parseGroqWaitSeconds(err.message);
      if (waitSec > 60) {
        const waitMin = Math.ceil(waitSec / 60);
        throw new Error(`本日の無料トークン上限に達しました。約${waitMin}分後に再度お試しください。`);
      }
      
      const countdown = Math.ceil(waitSec) + 2;
      for (let s = countdown; s > 0; s--) {
        loadingText.textContent = `⏳ レート制限中... ${s}秒後にリトライ (試行${attempt + 1}/${maxRetries})`;
        await sleep(1000);
      }
    }
  }
}

// ── Groq API コール ──────────────────────────────────────────
async function callGroqAPI(filename, content, instruction, apiKey) {
  if (!/^[\x20-\x7E]+$/.test(apiKey)) {
    throw new Error('APIキーに無効な文字が含まれています。');
  }

  const prompt = `You are a professional file editor, code translator and content optimizer.
Below is the raw content of the file named "${filename}".

=== FILE CONTENT START ===
${content}
=== FILE CONTENT END ===

The user wants to perform the following action on this file:
"${instruction}"

CRITICAL RULES:
- Perform the requested operation accurately.
- Return ONLY the updated file content. Do NOT wrap it in markdown code blocks (like \`\`\`js or \`\`\`text), do NOT add any conversational introduction, notes, markdown formatting, explanations, or warnings.
- The output must be a direct drop-in replacement for the original file content.`;

  const response = await fetch(`https://api.groq.com/openai/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      messages: [{ role: 'user', content: prompt }]
    })
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error?.message || 'API Request failed');
  }

  const data = await response.json();
  let text = data.choices[0].message.content;
  
  text = text.trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```[a-zA-Z0-9]*\n/, '').replace(/\n```$/, '');
  }
  
  return text;
}

function parseGroqWaitSeconds(msg) {
  const minSec = msg.match(/try again in (\d+)m(\d+\.?\d*)s/i);
  if (minSec) return parseInt(minSec[1]) * 60 + parseFloat(minSec[2]);
  const secOnly = msg.match(/try again in (\d+\.?\d*)s/i);
  if (secOnly) return parseFloat(secOnly[1]);
  return 15;
}
