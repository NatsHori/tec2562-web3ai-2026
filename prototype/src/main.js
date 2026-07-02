import './style.css'

const apiKeyInput = document.getElementById('api-key-input');
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const fileStatus = document.getElementById('file-status');
const promptInput = document.getElementById('prompt-input');
const processBtn = document.getElementById('process-btn');
const downloadBtn = document.getElementById('download-btn');
const aiLoading = document.getElementById('ai-loading');
const loadingText = document.getElementById('loading-text');
const beforeText = document.getElementById('before-text');
const afterText = document.getElementById('after-text');
const presetBtns = document.querySelectorAll('.preset-btn');

let selectedFile = null;
let fileContent = '';
let processedContent = '';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function handleFile(file) {
  if (!file) return;
  selectedFile = file;
  fileStatus.textContent = `📄 ${file.name} (${(file.size / 1024).toFixed(2)} KB)`;
  
  const reader = new FileReader();
  reader.onload = (e) => {
    fileContent = e.target.result;
    beforeText.value = fileContent;
    processBtn.disabled = false;
    downloadBtn.disabled = true;
    afterText.value = '';
    processedContent = '';
  };
  reader.readAsText(file);
}

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('dragover');
});

dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('dragover');
});

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('dragover');
  const files = e.dataTransfer.files;
  if (files.length > 0) {
    handleFile(files[0]);
  }
});

fileInput.addEventListener('change', (e) => {
  const files = e.target.files;
  if (files.length > 0) {
    handleFile(files[0]);
  }
});

presetBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    promptInput.value = btn.dataset.prompt;
    promptInput.focus();
  });
});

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
  } catch (err) {
    console.error(err);
    alert('AIの処理に失敗しました: ' + err.message);
  } finally {
    aiLoading.classList.remove('visible');
    processBtn.disabled = false;
  }
});

downloadBtn.addEventListener('click', () => {
  if (!processedContent || !selectedFile) return;
  
  const blob = new Blob([processedContent], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  
  a.href = url;
  a.download = 'edited_' + selectedFile.name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
});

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

  // 直接外部のGroq APIへリクエストを送る (CORSエラーはElectron側のwebSecurity: falseで解決)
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
