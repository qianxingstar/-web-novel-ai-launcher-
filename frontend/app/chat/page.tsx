"use client";

// 界面一：AI 对话主界面（单会话）
// 对话流程全部由 /api/chat 服务端编排：意图识别 → 参数检查 → runFeature → 结果卡片

import { useCallback, useEffect, useState } from "react";
import ChatHeader from "./components/ChatHeader";
import MessageList, { type ClarifyAction } from "./components/MessageList";
import Composer from "./components/Composer";
import type { Feature, Message } from "@/lib/types";
import { chatApi, messagesApi, stateApi, type ChatSendBody } from "@/lib/api";
import { useWaitHint } from "@/lib/useWaitHint";

export default function ChatPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingFeature, setPendingFeature] = useState<Feature | "auto">("auto");
  const [isStreaming, setIsStreaming] = useState(false);
  const waitHint = useWaitHint(isStreaming);

  useEffect(() => {
    messagesApi.list().then((msgs) => {
      setMessages(msgs);
      setLoading(false);
    });
  }, []);

  // 统一发送入口：全部交给 /api/chat，服务端返回本轮追加的消息
  const send = useCallback(
    async (body: ChatSendBody) => {
      if (isStreaming) return;
      setIsStreaming(true);
      try {
        const res = await chatApi.send({
          ...body,
          settingSetId: stateApi.getActiveSettingSetId() ?? undefined,
        });
        if (res.ok) {
          setMessages((prev) => [...prev, ...res.messages]);
        } else {
          alert(res.message);
        }
      } catch {
        alert("网络异常，请稍后重试。");
      } finally {
        setIsStreaming(false);
      }
    },
    [isStreaming]
  );

  const handleSend = useCallback(
    (
      text: string,
      feature: Feature | "auto",
      fileRefs?: { id: string; name: string }[]
    ) => {
      send({ text, feature, fileIds: fileRefs?.map((f) => f.id) });
    },
    [send]
  );

  // 追问表单点击：不重复写用户消息（retry），直接执行所选功能
  const handleClarify = useCallback(
    (action: ClarifyAction) => {
      if (action.kind === "feature") {
        send({ text: action.text, feature: action.feature, retry: true });
      } else {
        stateApi.setActiveSettingSetId(action.setId);
        send({ text: action.text, feature: "consistency", settingSetId: action.setId, retry: true });
      }
    },
    [send]
  );

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-slate-400 text-sm">加载中…</div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-slate-50">
      <ChatHeader />
      <MessageList
        messages={messages}
        isStreaming={isStreaming}
        waitHint={waitHint}
        onPickFeature={(f) => setPendingFeature(f)}
        onClarify={handleClarify}
      />
      <Composer
        onSend={handleSend}
        disabled={isStreaming}
        pendingFeature={pendingFeature}
        onFeatureChange={setPendingFeature}
      />
    </div>
  );
}
