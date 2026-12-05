/**
 * Gossip «Мой Сейф» — Прямой коннектор к локальному ИИ на ПК (Ollama :11434 / LM Studio :1234).
 *
 * Выполняет запросы напрямую из браузера или Electron-приложения пользователя (`window.fetch`)
 * к локальному серверу на его компьютере (без проксирования через удалённый VPS).
 */

/**
 * Проверяет доступность локального сервера Ollama (`http://localhost:11434`)
 * или LM Studio (`http://localhost:1234`) напрямую с устройства пользователя
 * и возвращает список установленных моделей.
 */
export async function probeLocalhostLlmServer(baseUrl = 'http://localhost:11434/v1'): Promise<{
  ok: boolean;
  models: string[];
  serverType: 'ollama' | 'openai_compat' | 'unreachable';
  error?: string;
}> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const rootUrl = cleanBase.replace(/\/v1$/, '');

  // 1. Проверяем нативный эндпоинт Ollama `/api/tags`
  try {
    const resp = await fetch(`${rootUrl}/api/tags`, { method: 'GET' });
    if (resp.ok) {
      const data = await resp.json();
      const models = Array.isArray(data?.models)
        ? data.models.map((m: any) => String(m.name || m.model)).filter(Boolean)
        : [];
      return { ok: true, models, serverType: 'ollama' };
    }
  } catch {}

  // 2. Проверяем OpenAI-совместимый `/v1/models` (LM Studio / Ollama / Jan)
  try {
    const modelsEndpoint = cleanBase.endsWith('/v1') ? `${cleanBase}/models` : `${cleanBase}/v1/models`;
    const resp = await fetch(modelsEndpoint, { method: 'GET' });
    if (resp.ok) {
      const data = await resp.json();
      const models = Array.isArray(data?.data)
        ? data.data.map((m: any) => String(m.id)).filter(Boolean)
        : [];
      return { ok: true, models, serverType: 'openai_compat' };
    }
  } catch (err: any) {
    return {
      ok: false,
      models: [],
      serverType: 'unreachable',
      error:
        `Локальный сервер ${cleanBase} не обнаружен на этом компьютере (${err?.message || 'Connection refused'}). ` +
        `Запустите Ollama (OLLAMA_ORIGINS="https://skuf-net.ru,http://localhost:5173,capacitor://localhost,app://." ollama serve) или LM Studio.`,
    };
  }

  return {
    ok: false,
    models: [],
    serverType: 'unreachable',
    error: `Локальный сервер ${cleanBase} не ответил.`,
  };
}

/**
 * Вызывает локальную нейросеть (Ollama / LM Studio) напрямую с устройства пользователя.
 */
export async function callLocalhostLlmDirect(params: {
  baseUrl: string;
  modelId: string;
  systemPrompt: string;
  userPrompt: string;
  apiKey?: string;
}): Promise<{ reply: string; model: string; engine: string; latencyMs: number }> {
  const started = Date.now();
  const cleanBase = (params.baseUrl || 'http://localhost:11434/v1').trim().replace(/\/+$/, '');
  const endpoint = cleanBase.endsWith('/chat/completions')
    ? cleanBase
    : cleanBase.endsWith('/v1')
      ? `${cleanBase}/chat/completions`
      : `${cleanBase}/v1/chat/completions`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.apiKey) {
    headers['Authorization'] = `Bearer ${params.apiKey}`;
  }

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: params.modelId || 'qwen2.5:latest',
      messages: [
        { role: 'system', content: params.systemPrompt },
        { role: 'user', content: params.userPrompt },
      ],
      temperature: 0.65,
      stream: false,
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`HTTP ${resp.status} от локального сервера (${endpoint}): ${errText.slice(0, 220)}`);
  }

  const data = await resp.json();
  const content = data?.choices?.[0]?.message?.content || data?.message?.content;
  if (!content || typeof content !== 'string') {
    throw new Error('Пустой ответ от локального сервера Ollama / LM Studio');
  }

  return {
    reply: content.trim(),
    model: params.modelId,
    engine: `localhost_direct:${params.modelId}`,
    latencyMs: Date.now() - started,
  };
}
