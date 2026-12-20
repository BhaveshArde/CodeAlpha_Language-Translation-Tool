(() => {
  "use strict";

  const LOCALES = {
    en: "en-US",
    hi: "hi-IN",
    mr: "mr-IN",
    es: "es-ES",
    fr: "fr-FR",
    de: "de-DE",
    ja: "ja-JP",
    ko: "ko-KR",
    ar: "ar-SA",
    pt: "pt-PT",
  };

  const $ = (id) => document.getElementById(id);

  const el = {
    sourceLang: $("sourceLang"),
    targetLang: $("targetLang"),
    sourceText: $("sourceText"),
    translatedText: $("translatedText"),
    charCount: $("charCount"),
    statusText: $("statusText"),
    errorBanner: $("errorBanner"),
    swapBtn: $("swapBtn"),
    clearBtn: $("clearBtn"),
    speakBtn: $("speakBtn"),
    copyBtn: $("copyBtn"),
    translateBtn: $("translateBtn"),
  };

  if (!el.sourceLang || !el.targetLang || !el.sourceText || !el.translatedText || !el.translateBtn) {
    console.error("Translator UI elements missing.");
    return;
  }

  const synth = "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined"
    ? window.speechSynthesis
    : null;

  const state = {
    maxLength: Number(el.sourceText.getAttribute("maxlength")) || 500,
    controller: null,
    copyTimer: null,
    detectedLang: "",
    voices: [],
    utterance: null, // Keeps utterance alive so Chromium doesn't GC it mid-speech
    isSpeaking: false,
  };

  const setError = (msg = "") => {
    el.errorBanner.textContent = msg;
    el.errorBanner.hidden = !msg;
  };

  const setStatus = (msg) => {
    el.statusText.textContent = msg;
  };

  const updateCount = () => {
    el.charCount.textContent = `${el.sourceText.value.length} / ${state.maxLength}`;
  };

  const resetTranslateBtn = () => {
    el.translateBtn.disabled = false;
    el.translateBtn.textContent = "Translate";
  };

  const resetCopyBtn = () => {
    clearTimeout(state.copyTimer);
    state.copyTimer = null;
    el.copyBtn.textContent = "Copy";
  };

  // --- Text-to-Speech (fixed for async voices, cancel timing & GC bugs) ---
  const loadVoices = () => {
    if (!synth) return [];
    const list = synth.getVoices();
    if (list.length) state.voices = list;
    return state.voices;
  };

  if (synth) {
    loadVoices();
    if ("onvoiceschanged" in synth) {
      synth.addEventListener("voiceschanged", loadVoices);
    }
  }

  const findVoice = (code) => {
    const voices = loadVoices();
    const locale = (LOCALES[code] || code).toLowerCase();
    const short = locale.split("-")[0];
    return (
      voices.find((v) => v.lang.toLowerCase() === locale) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(`${short}-`)) ||
      voices.find((v) => v.lang.toLowerCase() === short) ||
      null
    );
  };

  const stopSpeech = () => {
    if (synth && (synth.speaking || synth.pending)) {
      synth.cancel();
    }
    state.utterance = null;
    state.isSpeaking = false;
    el.speakBtn.textContent = "Listen";
    el.speakBtn.setAttribute("aria-pressed", "false");
  };

  const handleSpeak = () => {
    setError("");
    const text = el.translatedText.value.trim();
    if (!text) return setError("Nothing to read aloud yet.");
    if (!synth) return setError("Text-to-speech isn't supported in this browser.");

    if (state.isSpeaking || synth.speaking) {
      stopSpeech();
      setStatus("Ready");
      return;
    }

    const langCode = el.targetLang.value;
    const locale = LOCALES[langCode] || langCode;
    const voice = findVoice(langCode);

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = voice ? voice.lang : locale;
    if (voice) utterance.voice = voice;
    utterance.rate = 0.95;

    utterance.onstart = () => {
      state.isSpeaking = true;
      el.speakBtn.textContent = "Stop";
      el.speakBtn.setAttribute("aria-pressed", "true");
      setStatus("Speaking...");
    };

    utterance.onend = () => {
      stopSpeech();
      setStatus("Ready");
    };

    utterance.onerror = (e) => {
      const canceled = e.error === "canceled" || e.error === "interrupted";
      stopSpeech();
      setStatus("Ready");
      if (!canceled) {
        setError(`No speech voice available for '${langCode}' on this device.`);
      }
    };

    state.utterance = utterance;
    synth.cancel();
    if (synth.paused) synth.resume();

    // Small delay prevents Chromium from dropping utterances right after cancel()
    setTimeout(() => {
      if (state.utterance === utterance) synth.speak(utterance);
    }, 50);
  };

  // --- API Helper ---
  const fetchJson = async (url, options) => {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(typeof data.detail === "string" ? data.detail : `HTTP ${res.status}`);
    }
    return data;
  };

  // --- App Actions ---
  const loadLanguages = async () => {
    setError("");
    setStatus("Loading languages...");
    try {
      const data = await fetchJson("/languages");
      if (data.max_length > 0) {
        state.maxLength = data.max_length;
        el.sourceText.maxLength = state.maxLength;
      }

      const list = Array.isArray(data.languages) ? data.languages : [];
      const codes = new Set(list.map((l) => l.code));

      el.sourceLang.replaceChildren(...list.map((l) => new Option(l.name, l.code)));
      el.targetLang.replaceChildren(
        ...list.filter((l) => l.code !== "auto").map((l) => new Option(l.name, l.code))
      );

      el.sourceLang.value = codes.has("en") ? "en" : "auto";
      el.targetLang.value = codes.has("hi") ? "hi" : el.targetLang.options[0]?.value || "";
      updateCount();
      setStatus("Ready");
    } catch (err) {
      setError(err.message || "Failed to load languages.");
      setStatus("Error");
    }
  };

  const handleTranslate = async () => {
    setError("");
    stopSpeech();

    const text = el.sourceText.value.trim();
    if (!text) {
      el.sourceText.focus();
      return setError("Please enter text to translate.");
    }

    state.controller?.abort();
    const controller = new AbortController();
    state.controller = controller;

    el.translateBtn.disabled = true;
    el.translateBtn.textContent = "Translating...";
    setStatus("Translating...");

    try {
      const data = await fetchJson("/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          text,
          source_lang: el.sourceLang.value,
          target_lang: el.targetLang.value,
        }),
      });

      if (controller.signal.aborted) return;

      el.translatedText.value = data.translated_text || "";
      el.translatedText.lang = el.targetLang.value;
      state.detectedLang = data.source_lang || "";
      resetCopyBtn();

      const label = data.provider ? `Translated via ${data.provider}` : "Translated";
      setStatus(el.sourceLang.value === "auto" && state.detectedLang
        ? `${label} (detected: ${state.detectedLang})`
        : label);
    } catch (err) {
      if (err.name === "AbortError") return;
      setError(err.message || "Translation failed.");
      setStatus("Error");
    } finally {
      if (state.controller === controller) {
        state.controller = null;
        resetTranslateBtn();
      }
    }
  };

  const handleSwap = () => {
    setError("");
    stopSpeech();

    const src = el.sourceLang.value === "auto" ? state.detectedLang : el.sourceLang.value;
    if (!src || src === "auto") {
      return setError("Select a source language or translate first to swap.");
    }

    const oldTarget = el.targetLang.value;
    el.sourceLang.value = oldTarget;
    el.targetLang.value = src;

    [el.sourceText.value, el.translatedText.value] = [el.translatedText.value, el.sourceText.value];
    el.translatedText.lang = el.targetLang.value;
    state.detectedLang = "";
    resetCopyBtn();
    updateCount();
  };

  const handleClear = () => {
    setError("");
    stopSpeech();
    resetCopyBtn();

    state.controller?.abort();
    state.controller = null;
    resetTranslateBtn(); // Fixes button staying stuck disabled on Clear

    el.sourceText.value = "";
    el.translatedText.value = "";
    state.detectedLang = "";
    updateCount();
    setStatus("Ready");
    el.sourceText.focus();
  };

  const handleCopy = async () => {
    setError("");
    const text = el.translatedText.value;
    if (!text.trim()) return setError("Nothing to copy yet.");

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const tmp = Object.assign(document.createElement("textarea"), { value: text });
      tmp.style.cssText = "position:fixed;opacity:0;pointer-events:none";
      document.body.appendChild(tmp);
      tmp.select();
      const ok = document.execCommand("copy");
      tmp.remove();
      if (!ok) return setError("Clipboard blocked. Copy manually with Ctrl+C.");
    }

    resetCopyBtn();
    el.copyBtn.textContent = "Copied!";
    state.copyTimer = setTimeout(resetCopyBtn, 1500);
  };

  // --- Events ---
  el.sourceText.addEventListener("input", updateCount);
  el.sourceText.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      handleTranslate();
    }
  });
  el.translateBtn.addEventListener("click", handleTranslate);
  el.swapBtn?.addEventListener("click", handleSwap);
  el.clearBtn?.addEventListener("click", handleClear);
  el.copyBtn?.addEventListener("click", handleCopy);
  el.speakBtn?.addEventListener("click", handleSpeak);
  window.addEventListener("beforeunload", () => {
    stopSpeech();
    state.controller?.abort();
  });

  updateCount();
  loadLanguages();
})();