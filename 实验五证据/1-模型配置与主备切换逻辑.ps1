$fe = "c:\Users\16078\Desktop\ai_big_homework\txt_up\frontend"

function Show-Code($file, $start, $end, $title) {
  Write-Host ""
  Write-Host ("===== " + $title + "  (" + $file + " L" + $start + "-L" + $end + ") =====") -ForegroundColor Cyan
  $lines = Get-Content (Join-Path $fe $file) -Encoding UTF8
  for ($i = $start; $i -le $end; $i++) {
    "{0,4} | {1}" -f $i, $lines[$i - 1]
  }
}

Write-Host "===== 1. 模型配置 frontend/.env.local（密钥已脱敏）=====" -ForegroundColor Cyan
Get-Content (Join-Path $fe ".env.local") -Encoding UTF8 | ForEach-Object {
  if ($_ -match "^\s*ZHIPU_API_KEY\s*=") { "ZHIPU_API_KEY=`"sk-****（已配置，运行时读取）`"" } else { $_ }
}

Show-Code "lib/llm.ts" 17 40 "2. 双模型注册与主备顺序（智谱在前，Ollama 在后）"
Show-Code "lib/llm.ts" 100 125 "3. 降级链：主通道重试耗尽 → 备通道只试一次 → 全部失败交规则兜底"
Show-Code "lib/features/engine.ts" 79 91 "4. 调用入口：业务功能统一走 llmJSON，失败降级为 degraded 规则结果"

Write-Host ""
Write-Host "===== 5. 当前可用模型 =====" -ForegroundColor Cyan
Write-Host ("主通道 : zhipu / " + ((Get-Content (Join-Path $fe ".env.local") -Encoding UTF8 | Select-String "ZHIPU_MODEL_NAME") -split "=")[1].Trim('" '))
Write-Host ("备通道 : ollama / " + ((Get-Content (Join-Path $fe ".env.local") -Encoding UTF8 | Select-String "OLLAMA_MODEL_NAME") -split "=")[1].Trim('" '))
