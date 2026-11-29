# 截图2：真实调用主通道（智谱 glm-4-flash）
$envPath = "c:\Users\16078\Desktop\ai_big_homework\txt_up\frontend\.env.local"
function Get-EnvVal($n) {
  $line = Get-Content $envPath | Where-Object { $_ -match "^\s*$n\s*=" } | Select-Object -First 1
  ($line -replace "^\s*$n\s*=\s*", "") -replace '^"|"$', ''
}
$key   = Get-EnvVal "ZHIPU_API_KEY"
$base  = Get-EnvVal "ZHIPU_BASE_URL"
$model = Get-EnvVal "ZHIPU_MODEL_NAME"

Write-Host "=== 真实调用 1/2：主通道 智谱 ===" -ForegroundColor Cyan
Write-Host ("模型名称 : {0}" -f $model)
Write-Host ("接口地址 : {0}chat/completions" -f $base)
Write-Host ("API Key  : {0}****（长度 {1}，已从 .env.local 读取）" -f $key.Substring(0,4), $key.Length)

$task = "用一句话说明：网文写作里的'" + [char]0x53BB + "AI" + [char]0x5473 + "'指什么？"
Write-Host ("任务输入 : {0}" -f $task)

$body = @{
  model       = $model
  temperature = 0.3
  messages    = @(@{ role = "user"; content = $task })
} | ConvertTo-Json -Depth 5 -Compress

$sw = [Diagnostics.Stopwatch]::StartNew()
$r = Invoke-RestMethod -Uri ($base + "chat/completions") -Method Post `
      -Headers @{ Authorization = "Bearer $key" } `
      -ContentType "application/json; charset=utf-8" `
      -Body ([Text.Encoding]::UTF8.GetBytes($body))
$sw.Stop()

Write-Host ("响应模型 : {0}" -f $r.model)
Write-Host ("耗时     : {0} ms" -f $sw.ElapsedMilliseconds)
Write-Host ("Token    : 输入 {0} / 输出 {1}" -f $r.usage.prompt_tokens, $r.usage.completion_tokens)
Write-Host "=== 输出结果 ===" -ForegroundColor Green
Write-Host $r.choices[0].message.content
