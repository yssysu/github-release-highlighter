// ==UserScript==
// @name         GitHub Release Auto Highlight
// @namespace    https://github.com/crazypeace
// @version      2.4.0
// @description  自动高亮 GitHub Release 推荐下载；修复 macOS 文件格式识别与自动跳转
// @author       crazypeace
// @match        https://github.com/*/*/releases*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";

  var RELEASE_DETAILS_SELECTOR =
    'details[data-target="details-toggle.detailsTarget"], details[id^="release-assets-"]';

  function detectPlatform() {
    var ua = navigator.userAgent || "";
    var plat = navigator.platform || "";
    var os = "unknown";

    if (/Windows/i.test(ua)) os = "windows";
    else if (
      /Mac OS X|Macintosh|MacIntel|MacPPC|Mac68K/i.test(ua) ||
      /Mac/i.test(plat)
    )
      os = "darwin";
    else if (/CrOS/i.test(ua)) os = "linux";
    else if (/Linux/i.test(ua) || /Linux/i.test(plat)) os = "linux";

    var arch = os === "darwin" ? "unknown" : "amd64";
    var lUA = ua.toLowerCase();
    var lPlat = plat.toLowerCase();

    if (/aarch64|arm64/.test(lUA) || /aarch64|arm64/.test(lPlat)) {
      arch = "arm64";
    } else if (
      /loongarch64|loong64/.test(lUA) ||
      /loongarch64|loong64/.test(lPlat)
    ) {
      arch = "loong64";
    } else if (/riscv64/.test(lUA) || /riscv64/.test(lPlat)) {
      arch = "riscv64";
    } else if (
      /x86_64|win64|wow64|amd64|x64/.test(lUA) ||
      /x86_64|amd64|x64/.test(lPlat)
    ) {
      arch = "amd64";
    }

    var winVersion = null;
    if (os === "windows") {
      var ntMatch = ua.match(/Windows NT (\d+\.\d+)/);
      if (ntMatch) {
        var ntVer = parseFloat(ntMatch[1]);
        if (ntVer <= 6.1) winVersion = "7";
        else if (ntVer <= 6.3) winVersion = "8";
        else winVersion = "10+";
      }
    }

    return { os: os, arch: arch, winVersion: winVersion };
  }

  function formatArchLabel(arch) {
    return arch === "unknown" ? "auto" : arch;
  }

  function isIgnoredAsset(lower) {
    return (
      lower.includes("source code") ||
      /\.(sha1|sha256|sha512|md5|asc|sig|txt|dgst|sum|checksum|checksums|blockmap|yml|yaml)$/i.test(
        lower,
      )
    );
  }

  function hasWindowsHint(lower) {
    return (
      /(^|[-_.])(windows|win32|win64|win)([-_.]|$)/.test(lower) ||
      /\.(exe|msi|msix|msixbundle)$/.test(lower)
    );
  }

  function hasLinuxHint(lower) {
    return (
      /(^|[-_.])(linux|gnu)([-_.]|$)/.test(lower) ||
      /\b(ubuntu|debian|fedora|rhel|centos|opensuse|archlinux|alpine)\b/.test(
        lower,
      ) ||
      /\.(deb|rpm|appimage|pkg\.tar\.zst)$/.test(lower)
    );
  }

  function hasMacHint(lower) {
    return (
      /(^|[-_.])(darwin|macos|osx)([-_.]|$)/.test(lower) ||
      /(^|[-_.])mac($|[-_.])/.test(lower) ||
      /apple[-_. ]?silicon/.test(lower) ||
      /(^|[-_.])universal2?($|[-_.])/.test(lower)
    );
  }

  function hasMacPackageFormat(lower) {
    return (
      /\.(dmg|pkg)$/.test(lower) ||
      /\.app(?:\.zip|\.tar\.gz|\.tgz|\.tar\.xz|\.tar\.bz2)$/.test(lower)
    );
  }

  function detectMacAssetArch(lower) {
    var hasArm =
      /(^|[-_.])(arm64|aarch64)([-_.]|$)/.test(lower) ||
      /apple[-_. ]?silicon/.test(lower);
    var hasX64 =
      /(^|[-_.])(amd64|x64|x86_64)([-_.]|$)/.test(lower) ||
      /(^|[-_.])intel($|[-_.])/.test(lower);
    var hasUniversal =
      /(^|[-_.])universal2?($|[-_.])/.test(lower) || (hasArm && hasX64);

    if (hasUniversal) return "universal";
    if (hasArm) return "arm64";
    if (hasX64) return "amd64";
    return "unknown";
  }

  function matchScore(filename, os, arch, winVersion) {
    var lower = filename.toLowerCase();
    if (isIgnoredAsset(lower)) return -1;

    var osMatch = false;

    if (os === "windows") {
      osMatch = hasWindowsHint(lower);
    } else if (os === "darwin") {
      osMatch = hasMacHint(lower) || hasMacPackageFormat(lower);
    } else if (os === "linux") {
      osMatch = hasLinuxHint(lower);
    }

    if (!osMatch) return -1;

    var score = 100;
    if (lower.includes("-desktop")) score -= 5;

    if (os === "windows") {
      var archMatch = false;
      if (arch === "amd64") {
        archMatch =
          lower.includes("amd64") ||
          lower.includes("x86_64") ||
          lower.includes("x64") ||
          /[-_.]64[-_.]/.test(lower) ||
          /[-_.]64$/.test(lower);
      } else if (arch === "arm64") {
        archMatch = lower.includes("arm64") || lower.includes("aarch64");
      } else if (arch === "loong64") {
        archMatch = lower.includes("loong64") || lower.includes("loongarch64");
      } else if (arch === "riscv64") {
        archMatch = lower.includes("riscv64");
      }

      if (!archMatch) return -1;

      if (lower.endsWith(".exe")) score += 10;
      else if (lower.endsWith(".msi")) score += 6;
      else if (lower.endsWith(".msix") || lower.endsWith(".msixbundle"))
        score += 5;

      if (/win(?:dows)?[-_]?7/i.test(lower)) {
        score += winVersion === "7" ? 20 : -50;
      }

      return score;
    }

    if (os === "linux") {
      var linuxArchMatch = false;
      if (arch === "amd64") {
        linuxArchMatch =
          lower.includes("amd64") ||
          lower.includes("x86_64") ||
          lower.includes("x64") ||
          /[-_.]64[-_.]/.test(lower) ||
          /[-_.]64$/.test(lower);
      } else if (arch === "arm64") {
        linuxArchMatch = lower.includes("arm64") || lower.includes("aarch64");
      } else if (arch === "loong64") {
        linuxArchMatch = lower.includes("loong64") || lower.includes("loongarch64");
      } else if (arch === "riscv64") {
        linuxArchMatch = lower.includes("riscv64");
      }

      if (!linuxArchMatch) return -1;

      if (lower.endsWith(".deb")) score += 6;
      else if (lower.endsWith(".rpm")) score += 4;
      else if (lower.endsWith(".appimage")) score += 4;

      return score;
    }

    if (os === "darwin") {
      var macArch = detectMacAssetArch(lower);

      if (arch === "arm64") {
        if (macArch === "arm64") score += 8;
        else if (macArch === "universal") score += 7;
        else if (macArch === "unknown") score += 4;
        else score += 2;
      } else if (arch === "amd64") {
        if (macArch === "amd64") score += 8;
        else if (macArch === "universal") score += 7;
        else if (macArch === "unknown") score += 4;
        else score -= 30;
      } else {
        if (macArch === "universal") score += 8;
        else if (macArch === "amd64") score += 6;
        else if (macArch === "unknown") score += 5;
        else score += 3;
      }

      if (lower.endsWith(".dmg")) score += 8;
      else if (lower.endsWith(".pkg")) score += 7;
      else if (/\.app\.zip$/.test(lower)) score += 6;
      else if (/\.app\.(?:tar\.gz|tgz|tar\.xz|tar\.bz2)$/.test(lower))
        score += 5;
      else if (lower.endsWith(".zip")) score += 4;
      else if (/\.(?:tar\.gz|tgz|tar\.xz|tar\.bz2)$/.test(lower))
        score += 3;

      return score;
    }

    return -1;
  }

  function injectStyles() {
    if (document.getElementById("gh-release-style")) return;

    var style = document.createElement("style");
    style.id = "gh-release-style";
    style.textContent = [
      "@keyframes release-glow-pulse{0%,100%{box-shadow:0 0 4px rgba(46,160,67,.3)}50%{box-shadow:0 0 14px rgba(46,160,67,.7)}}",
      ".gh-release-highlight{background:rgba(46,160,67,.1)!important;border-left:4px solid #2ea043!important;border-radius:6px!important;animation:release-glow-pulse 2s ease-in-out 4}",
      'body[data-color-mode="dark"] .gh-release-highlight{background:rgba(46,160,67,.15)!important}',
      ".gh-release-badge{display:inline-block;margin-left:8px;padding:2px 10px;font-size:12px;font-weight:600;color:#fff;background:linear-gradient(135deg,#2ea043,#238636);border-radius:12px;vertical-align:middle;line-height:18px;letter-spacing:.3px}",
      ".gh-release-btn{display:inline-flex;align-items:center;gap:4px;margin-left:8px;padding:2px 10px;font-size:12px;font-weight:600;color:#fff;background:linear-gradient(135deg,#238636,#1a7f37);border:1px solid rgba(255,255,255,.15);border-radius:12px;cursor:pointer;line-height:20px;vertical-align:middle;transition:all .15s ease;white-space:nowrap}",
      ".gh-release-btn:hover{background:linear-gradient(135deg,#2ea043,#238636);box-shadow:0 0 8px rgba(46,160,67,.4);transform:scale(1.05)}",
      ".gh-release-btn:active{transform:scale(.97)}",
      ".gh-release-btn.done{background:linear-gradient(135deg,#1a7f37,#156d2e);opacity:.7;cursor:default}",
    ].join("");

    document.head.appendChild(style);
  }

  function getPlatformButtonText(platform) {
    return "📥 " + platform.os + "/" + formatArchLabel(platform.arch);
  }

  function getPlatformBadgeText(platform) {
    return "✔ " + platform.os + " " + formatArchLabel(platform.arch);
  }

  function isReleaseDetails(node) {
    return !!(
      node &&
      node.tagName === "DETAILS" &&
      (node.dataset.target === "details-toggle.detailsTarget" ||
        /^release-assets-/.test(node.id || ""))
    );
  }

  function getReleaseDetails(root) {
    return (root || document).querySelectorAll(RELEASE_DETAILS_SELECTOR);
  }

  function setButtonIdle(details) {
    var btn = details.querySelector(".gh-release-btn");
    if (!btn) return;
    btn.textContent = getPlatformButtonText(detectPlatform());
    btn.classList.remove("done");
  }

  function syncButtonState(details, bestRow, shouldScroll) {
    var btn = details.querySelector(".gh-release-btn");
    if (!btn) return;

    if (!bestRow) {
      details.dataset.ghReleaseScrollKey = "";
      setButtonIdle(details);
      return;
    }

    btn.textContent = "✔ Done";
    btn.classList.add("done");

    if (!shouldScroll || !details.open) return;

    var link = bestRow.querySelector("a");
    var key = link
      ? link.getAttribute("href") || link.textContent.trim()
      : bestRow.textContent.trim();

    if (key && details.dataset.ghReleaseScrollKey === key) return;
    if (key) details.dataset.ghReleaseScrollKey = key;

    bestRow.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function highlightInContainer(container, options) {
    options = options || {};

    var platform = detectPlatform();
    var rows = container.querySelectorAll("li.Box-row");
    if (rows.length === 0) return 0;

    for (var j = 0; j < rows.length; j++) {
      rows[j].classList.remove("gh-release-highlight");
      var old = rows[j].querySelector(".gh-release-badge");
      if (old) old.remove();
    }

    var bestRow = null;
    var bestScore = -1;

    for (var i = 0; i < rows.length; i++) {
      var link = rows[i].querySelector("a");
      if (!link) continue;

      var score = matchScore(
        link.textContent.trim(),
        platform.os,
        platform.arch,
        platform.winVersion,
      );

      if (score > bestScore) {
        bestScore = score;
        bestRow = rows[i];
      }
    }

    if (bestRow && bestScore > 0) {
      bestRow.classList.add("gh-release-highlight");

      var a = bestRow.querySelector("a");
      if (a && !a.querySelector(".gh-release-badge")) {
        var badge = document.createElement("span");
        badge.className = "gh-release-badge";
        badge.textContent = getPlatformBadgeText(platform);
        a.appendChild(badge);
      }

      syncButtonState(container, bestRow, !!options.scroll);
      return rows.length;
    }

    syncButtonState(container, null, false);
    return 0;
  }

  function createRecommendButton(details) {
    var platform = detectPlatform();
    var btn = document.createElement("span");
    btn.className = "gh-release-btn";
    btn.textContent = getPlatformButtonText(platform);
    btn.title = "手动高亮推荐下载（自动检测失败时使用）";

    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();

      var count = highlightInContainer(details, { scroll: true });

      if (count > 0) {
        btn.textContent = "✔ Done";
        btn.classList.add("done");
      } else {
        btn.textContent = "⚠ 无匹配文件";
        btn.classList.remove("done");
        setTimeout(function () {
          setButtonIdle(details);
        }, 2000);
      }
    });

    return btn;
  }

  function scheduleHighlight(details, delay, shouldScroll) {
    setTimeout(function () {
      highlightInContainer(details, { scroll: shouldScroll });
    }, delay);
  }

  function setupFragmentListener(fragment, details) {
    if (!fragment || fragment.dataset.ghReleaseBound === "1") {
      if (details.querySelectorAll("li.Box-row").length > 0) {
        highlightInContainer(details, { scroll: details.open });
      }
      return;
    }

    fragment.dataset.ghReleaseBound = "1";

    fragment.addEventListener("load", function () {
      scheduleHighlight(details, 80, true);
      scheduleHighlight(details, 400, true);
    });

    if (details.querySelectorAll("li.Box-row").length > 0) {
      highlightInContainer(details, { scroll: details.open });
    }
  }

  var openObserver = new MutationObserver(function (mutations) {
    for (var i = 0; i < mutations.length; i++) {
      var details = mutations[i].target;
      if (!details.open) continue;

      var frag = details.querySelector(
        'include-fragment[src*="expanded_assets"]',
      );
      if (frag) setupFragmentListener(frag, details);

      scheduleHighlight(details, 80, true);
      scheduleHighlight(details, 500, true);
      scheduleHighlight(details, 1500, true);
    }
  });

  var domObserver = new MutationObserver(function (mutations) {
    for (var i = 0; i < mutations.length; i++) {
      var added = mutations[i].addedNodes;
      for (var j = 0; j < added.length; j++) {
        var node = added[j];
        if (!node || node.nodeType !== 1) continue;

        if (isReleaseDetails(node)) {
          setupDetails(node);
          continue;
        }

        if (
          node.tagName === "INCLUDE-FRAGMENT" &&
          node.getAttribute("src") &&
          node.getAttribute("src").indexOf("expanded_assets") !== -1
        ) {
          var parentDetails = node.closest("details");
          if (parentDetails) setupFragmentListener(node, parentDetails);
        }

        if (
          (node.classList && node.classList.contains("Box-row")) ||
          (node.querySelector && node.querySelector("li.Box-row"))
        ) {
          var owner = node.closest ? node.closest("details") : null;
          if (owner) highlightInContainer(owner, { scroll: owner.open });
        }

        if (node.querySelectorAll) {
          var nestedDetails = node.querySelectorAll(RELEASE_DETAILS_SELECTOR);
          for (var k = 0; k < nestedDetails.length; k++) {
            setupDetails(nestedDetails[k]);
          }
        }
      }
    }
  });

  var observedBody = null;

  function startDomObserver() {
    if (!document.body || observedBody === document.body) return;
    if (observedBody) domObserver.disconnect();

    domObserver.observe(document.body, { childList: true, subtree: true });
    observedBody = document.body;
  }

  function setupDetails(details) {
    injectStyles();

    if (!details.querySelector(".gh-release-btn")) {
      var summary = details.querySelector("summary");
      if (summary) {
        var anchor = summary.querySelector(".f3.text-bold, .text-bold");
        if (anchor && anchor.parentElement) {
          anchor.parentElement.appendChild(createRecommendButton(details));
        } else {
          summary.appendChild(createRecommendButton(details));
        }
      }
    }

    if (details.dataset.ghReleaseObserved !== "1") {
      openObserver.observe(details, {
        attributes: true,
        attributeFilter: ["open"],
      });
      details.dataset.ghReleaseObserved = "1";
    }

    var frag = details.querySelector('include-fragment[src*="expanded_assets"]');
    if (frag) setupFragmentListener(frag, details);

    if (details.querySelectorAll("li.Box-row").length > 0) {
      highlightInContainer(details, { scroll: details.open });
    } else if (details.open) {
      scheduleHighlight(details, 80, true);
      scheduleHighlight(details, 500, true);
    }
  }

  function init() {
    injectStyles();

    var allDetails = getReleaseDetails(document);
    for (var i = 0; i < allDetails.length; i++) {
      setupDetails(allDetails[i]);
    }

    startDomObserver();
  }

  init();

  document.addEventListener("pjax:end", init);
  document.addEventListener("turbo:load", init);
  document.addEventListener("turbo:render", init);
})();
