// 实测项目真实降级链：故意让主通道(智谱)鉴权失败 → 观察 lib/llm.ts 自动切换到 Ollama 本地模型
import { llmText } from "file:///C:/Users/16078/Desktop/ai_big_homework/txt_up/frontend/lib/llm.ts";

// 项目源码用 console.warn 记录切换日志，这里转到 stdout 以便同屏查看
console.warn = (...a: unknown[]) => console.log(...a);

process.env.ZHIPU_API_KEY = "sk-invalid-key-for-failover-test";
process.env.ZHIPU_BASE_URL = "https://open.bigmodel.cn/api/paas/v4/";
process.env.ZHIPU_MODEL_NAME = "glm-4-flash";
process.env.OLLAMA_URL = "http://127.0.0.1:11434/v1";
process.env.OLLAMA_MODEL_NAME = "qwen:1.8b";

console.log("=== 主备切换实测（运行项目真实入口 frontend/lib/llm.ts 的 llmText）===");
console.log("主通道：zhipu / glm-4-flash   ← 本次故意置为失效密钥");
console.log("备通道：ollama / qwen:1.8b    ← 主通道耗尽后自动接管\n");

const t0 = Date.now();
try {
  const out = await llmText([
    { role: "user", content: "用一句话说明：网文写作里的“去AI味”指什么？" },
  ]);
  console.log("\n[demo] 实际输出（备通道 ollama/qwen:1.8b 产生）:");
  console.log(out);
  console.log("[demo] 端到端耗时:", Date.now() - t0, "ms");
  console.log("[demo] 结论：主通道 401 后未中断服务，已由本地备用模型接管");
} catch (e) {
  console.error("[demo] 全部通道失败:", (e as Error).message);
}
