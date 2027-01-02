(function () {
  "use strict";

  var LANG_KEY = "of_lang";
  var THEME_KEY = "of_theme";
  var SUPPORTED_LANGS = { en: true, "zh-CN": true };

  var STATUS_MESSAGES = {
    success: {
      en: "Check your inbox to confirm your subscription. The confirmation link is valid for 24 hours.",
      zh: "请查收邮件并确认订阅，确认链接 24 小时内有效。"
    },
    invalid: {
      en: "Enter a valid email address and select at least one notification topic.",
      zh: "请输入有效的邮箱地址，并至少选择一个通知主题。"
    },
    verification: {
      en: "Human verification failed or has not completed. Please try again.",
      zh: "人机验证失败或尚未完成，请重试。"
    },
    ratelimit: {
      en: "Too many requests. Please wait and try again later.",
      zh: "请求过于频繁，请稍后再试。"
    },
    send_failed: {
      en: "The confirmation email could not be sent. Please try again later.",
      zh: "无法发送确认邮件，请稍后再试。"
    },
    network: {
      en: "Network error. Check the connection and try again.",
      zh: "网络错误，请检查连接后重试。"
    },
    error: {
      en: "The subscription could not be completed. Please try again later.",
      zh: "无法完成订阅，请稍后再试。"
    }
  };

  var CODE_TO_STATE = {
    invalid_email: "invalid",
    invalid_topics: "invalid",
    invalid_request: "invalid",
    verification_failed: "verification",
    rate_limited: "ratelimit",
    send_failed: "send_failed",
    not_configured: "error",
    token_error: "error",
    rate_limit_error: "error"
  };

  function safeStorageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      // Storage may be unavailable in private modes or sandboxed frames.
    }
  }

  function currentLang() {
    return document.documentElement.lang === "zh-CN" ? "zh-CN" : "en";
  }

  function setStatus(state) {
    var status = document.getElementById("subscribe-status");
    if (!status) {
      return;
    }
    var messages = STATUS_MESSAGES[state] || STATUS_MESSAGES.error;
    var lang = currentLang();
    status.setAttribute("data-state", state);
    status.textContent = messages[lang];
    status.className = "form-status is-" + (state === "success" ? "success" : "error");
  }

  function detectLang() {
    var stored = safeStorageGet(LANG_KEY);
    if (stored && SUPPORTED_LANGS[stored]) {
      return stored;
    }
    var navigatorLang = (navigator.language || "").toLowerCase();
    if (navigatorLang.indexOf("zh") === 0) {
      return "zh-CN";
    }
    return "en";
  }

  function applyLang(lang) {
    var next = SUPPORTED_LANGS[lang] ? lang : "en";
    var root = document.documentElement;
    root.lang = next;

    var suffix = next === "zh-CN" ? "zh" : "en";
    var title = root.getAttribute("data-title-" + suffix);
    if (title) {
      document.title = title;
    }
    var description = root.getAttribute("data-desc-" + suffix);
    var meta = document.querySelector('meta[name="description"]');
    if (meta && description) {
      meta.setAttribute("content", description);
    }

    var select = document.getElementById("lang-select");
    if (select) {
      select.value = next;
    }

    var labelled = document.querySelectorAll("[data-label-en]");
    for (var i = 0; i < labelled.length; i += 1) {
      var label = labelled[i].getAttribute("data-label-" + suffix);
      if (label) {
        labelled[i].setAttribute("aria-label", label);
      }
    }

    var status = document.getElementById("subscribe-status");
    if (status && status.getAttribute("data-state")) {
      setStatus(status.getAttribute("data-state"));
    }

    return next;
  }

  function detectTheme() {
    var stored = safeStorageGet(THEME_KEY);
    if (stored === "light" || stored === "dark") {
      return stored;
    }
    try {
      if (
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches
      ) {
        return "dark";
      }
    } catch (error) {
      // Fall through to light theme when media queries are unavailable.
    }
    return "light";
  }

  function applyTheme(theme) {
    var resolved = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", resolved);
    var button = document.getElementById("theme-toggle");
    if (button) {
      button.setAttribute("aria-pressed", resolved === "dark" ? "true" : "false");
    }
    return resolved;
  }

  function initControls() {
    var select = document.getElementById("lang-select");
    if (select) {
      select.addEventListener("change", function () {
        var next = applyLang(select.value);
        safeStorageSet(LANG_KEY, next);
      });
    }

    var button = document.getElementById("theme-toggle");
    if (button) {
      button.addEventListener("click", function () {
        var current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
        var next = current === "dark" ? "light" : "dark";
        applyTheme(next);
        safeStorageSet(THEME_KEY, next);
      });
    }

    applyLang(detectLang());
    applyTheme(detectTheme());
  }

  function readTurnstileToken(form) {
    var input = form.querySelector('input[name="cf-turnstile-response"]');
    if (input && input.value) {
      return input.value;
    }
    if (window.turnstile && typeof window.turnstile.getResponse === "function") {
      try {
        return window.turnstile.getResponse() || "";
      } catch (error) {
        return "";
      }
    }
    return "";
  }

  function resetTurnstile() {
    if (window.turnstile && typeof window.turnstile.reset === "function") {
      try {
        window.turnstile.reset();
      } catch (error) {
        // Ignore widget reset errors when Turnstile is unavailable.
      }
    }
  }

  function setBusy(form, submit, busy) {
    if (submit) {
      submit.disabled = busy;
    }
    form.setAttribute("aria-busy", busy ? "true" : "false");
  }

  function initSubscribe() {
    var form = document.getElementById("subscribe-form");
    if (!form) {
      return;
    }
    var submit = form.querySelector('button[type="submit"]');

    form.addEventListener("submit", function (event) {
      event.preventDefault();

      var emailInput = form.querySelector('input[name="email"]');
      var email = emailInput ? emailInput.value.trim() : "";
      var checked = form.querySelectorAll('input[name="topics"]:checked');
      var topics = [];
      for (var i = 0; i < checked.length; i += 1) {
        topics.push(checked[i].value);
      }

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || topics.length === 0) {
        setStatus("invalid");
        return;
      }

      var turnstileToken = readTurnstileToken(form);
      if (!turnstileToken) {
        setStatus("verification");
        return;
      }

      setBusy(form, submit, true);
      fetch("/api/subscribe", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({
          email: email,
          topics: topics,
          turnstileToken: turnstileToken
        })
      })
        .then(function (response) {
          return response
            .json()
            .catch(function () {
              return {};
            })
            .then(function (data) {
              return { response: response, data: data };
            });
        })
        .then(function (result) {
          if (result.response.ok && result.data && result.data.ok) {
            setStatus("success");
            form.reset();
          } else {
            var code = result.data && result.data.code;
            var state = CODE_TO_STATE[code];
            if (!state) {
              state = result.response.status === 429 ? "ratelimit" : "error";
            }
            setStatus(state);
          }
        })
        .catch(function () {
          setStatus("network");
        })
        .then(function () {
          setBusy(form, submit, false);
          resetTurnstile();
        });
    });
  }

  function init() {
    initControls();
    initSubscribe();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
