import os
"""Automated walkthrough: answers every question correctly (and some wrongly), checks for JS errors.
Usage: python3 -I tests/walkthrough.py http://localhost:8765  (run from repo root, server on that port)"""
import json, sys, pathlib
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8765"
ROOT = pathlib.Path(__file__).resolve().parent.parent
manifest = json.loads((ROOT / "content/manifest.json").read_text())
errors, problems = [], []

import re
def _plain(x): return re.sub(r"\[\[~?|~?\]\]|\*\*", "", str(x)).lower()
def _answers(q):
    if q["type"] == "single": return [q["options"][q["answer"]]]
    if q["type"] == "multi": return [q["options"][i] for i in q["answer"]]
    return q["answer"]
ORD = {2: "halv", 3: "tredjedel", 4: "fjärdedel", 5: "femtedel", 6: "sjättedel", 8: "åttondel", 10: "tiondel"}
NUMW = ["noll", "en", "två", "tre", "fyra", "fem", "sex", "sju", "åtta", "nio", "tio"]
def _implies(t, a):
    if re.fullmatch(r"\d+", a):
        n = int(a)
        for m in re.findall(r"\d+(?:\s*\+\s*\d+)+", t):
            if sum(int(x) for x in m.split("+")) == n: return True
        for x, y in re.findall(r"(\d+)\s*(?:gånger|×|x|\*)\s*(\d+)", t):
            if int(x) * int(y) == n: return True
    m = re.fullmatch(r"(\d+)/(\d+)", a)
    if m:
        n, d = int(m.group(1)), int(m.group(2))
        if d in ORD and n < len(NUMW) and n > 1 and (NUMW[n] + " " + ORD[d] + "ar") in t: return True
        from math import gcd
        for x, y in re.findall(r"(\d+)\s+av\s+(\d+)", t):
            x, y = int(x), int(y)
            if y and x * d == y * n: return True
    return False
def reveals_answer(q, text):
    """Anti-hack check: feedback after a wrong answer must never contain or spell out the answer."""
    t = _plain(text)
    for a in _answers(q):
        a = _plain(a).rstrip(".!?").strip()
        if not a: continue
        if _implies(t, a): return True
        if re.fullmatch(r"[\d/ %,]+", a):
            if re.search(r"(^|[^\d/])" + re.escape(a) + r"(?![\d/])", t): return True
        elif a in t: return True
        else:
            la = re.sub(r"[^\w]|_", "", a)
            if len(la) >= 3 and la in re.sub(r"[^\w]|_", "", t): return True
    return False

def shown(box, base):
    return base["twin"] if box.get_attribute("data-twin") == "1" and base.get("twin") else base

def _fill(box, q, correct, tried):
    t = q["type"]
    if t == "single":
        if correct: idx = q["answer"]
        else:
            wrong = [i for i in range(len(q["options"])) if i != q["answer"] and i not in tried]
            idx = wrong[0] if wrong else q["answer"]
        tried.append(idx)
        box.locator(f'.opt[data-i="{idx}"]').click()
        return idx == q["answer"]
    if t == "multi":
        wrong = [i for i in range(len(q["options"])) if i not in q["answer"]]
        idxs = q["answer"] if correct else (wrong[:len(q["answer"])] if not tried else (q["answer"][:len(q["answer"]) - 1] + wrong[:1]))
        tried.append(1)
        for i in idxs: box.locator(f'.opt[data-i="{i}"]').click()
        return correct
    val = q["answer"][0] if correct else ("999" if not tried else "998")
    tried.append(1)
    if q.get("input") == "fraction":
        n, d = (val.split("/") + ["1"])[:2] if "/" in val else (val, "1")
        box.locator(".fn").fill(n); box.locator(".fd").fill(d)
    else:
        box.locator(".txt").fill(val)
    return correct

def answer_test(page, q, box, correct=True):
    """Test mode: one try, no right/wrong shown until the end."""
    tried = []
    _fill(box, q, correct, tried)
    btn = box.locator(".check")
    if btn.is_disabled():
        problems.append(f"answer button disabled after answering: {q['q'][:60]}"); return None
    btn.click()
    fb = box.locator(".fb").last
    cls = fb.get_attribute("class") or ""
    if " saved" not in cls: problems.append(f"test mode shows right/wrong during the test: {q['q'][:60]} [{cls}]")
    if box.locator(".opt.right, .opt.tried").count(): problems.append(f"test mode marks options right/wrong: {q['q'][:60]}")
    if box.locator(".check").count(): problems.append(f"second try possible in test mode: {q['q'][:60]}")
    if not correct and reveals_answer(q, fb.inner_text()): problems.append(f"HACK: answer revealed in test mode: {q['q'][:60]}")
    return correct

def answer(page, q, box, correct=True):
    """correct=True: right on the first try. correct=False: one wrong try (checks the nudge never reveals
    the answer and the question stays locked), then the right answer."""
    tried = []
    if not correct:
        _fill(box, q, False, tried)
        btn = box.locator(".check")
        if btn.is_disabled():
            problems.append(f"check button disabled after answering: {q['q'][:60]}"); return None
        btn.click()
        fb = box.locator(".fb").last
        cls = fb.get_attribute("class") or ""
        if " again" not in cls: problems.append(f"no retry after a wrong answer (expected lock until right): {q['q'][:60]} [{cls}]")
        if reveals_answer(q, fb.inner_text()):
            problems.append(f"HACK: answer revealed after a wrong answer: {q['q'][:60]}")
        if box.locator(".opt.right, .opt.missed").count():
            problems.append(f"HACK: right option marked after a wrong answer: {q['q'][:60]}")
        if box.locator(".nextq").count() or page.locator(".nextq").count():
            problems.append(f"question not locked after a wrong answer: {q['q'][:60]}")
        if q["type"] == "multi":
            pass
    _fill(box, q, True, tried)
    btn = box.locator(".check")
    if btn.is_disabled():
        problems.append(f"check button disabled after answering: {q['q'][:60]}"); return None
    btn.click()
    fb = box.locator(".fb").last
    cls = fb.get_attribute("class") or ""
    ok = (" ok" in cls) or (" near" in cls)
    if not ok: problems.append(f"expected correct but got {cls}: {q['q'][:60]}")
    return ok and correct

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    for vp in [{"width": 390, "height": 844}, {"width": 1024, "height": 1366}]:
        page = b.new_page(viewport=vp)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: errors.append(f"console {m.type}: {m.text}") if m.type == "error" and "TUNNEL" not in m.text else None)
        page.goto(BASE + "/#/"); page.wait_for_selector(".navi")
        for a in manifest["assignments"]:
            if os.environ.get("ONLY") and a["id"] not in os.environ["ONLY"].split(","): continue
            data = json.loads((ROOT / a["file"]).read_text())
            if data.get("kind") == "missions": continue
            page.goto(f"{BASE}/#/a/{a['id']}"); page.wait_for_selector("h1")
            for t in data["topics"]:
                for i, c in enumerate(t["learn"]):
                    page.goto(f"{BASE}/#/a/{a['id']}/t/{t['id']}/learn/{i}"); page.wait_for_selector(".card h2")
                    if page.locator(".card h2").first.inner_text().strip() != c["title"].replace("[[","").replace("]]","").replace("**",""):
                        problems.append(f"learn title mismatch {t['id']}#{i}")
                    if c.get("try"):
                        answer(page, c["try"], page.locator(".trybox"), True)
                    # overflow check
                    sw = page.evaluate("document.documentElement.scrollWidth"); cw = page.evaluate("document.documentElement.clientWidth")
                    if sw > cw + 2: problems.append(f"horizontal overflow {vp['width']}px on learn {t['id']}#{i}")
                for mode in ["all-correct", "first-wrong"]:
                    page.goto(f"{BASE}/#/s/{a['subject']}"); page.wait_for_selector(".navi"); page.goto(f"{BASE}/#/a/{a['id']}"); page.wait_for_selector("h1"); page.goto(f"{BASE}/#/a/{a['id']}/t/{t['id']}/test"); page.wait_for_selector(".qbox")
                    for k in range(len(t["test"])):
                        box = page.locator(".qbox")
                        q = shown(box, t["test"][int(box.get_attribute("data-idx"))])
                        answer_test(page, q, box, correct=not (mode == "first-wrong" and k == 0))
                        sw = page.evaluate("document.documentElement.scrollWidth"); cw = page.evaluate("document.documentElement.clientWidth")
                        if sw > cw + 2: problems.append(f"horizontal overflow {vp['width']}px on test {t['id']} q{k+1}")
                        page.locator(".nextq").click()
                    page.wait_for_selector(".result")
                    score = page.locator(".score").inner_text()
                    exp = len(t["test"]) - (1 if mode == "first-wrong" else 0)
                    if not score.startswith(f"{exp} av"): problems.append(f"score {score} expected {exp} ({t['id']},{mode})")
                    if mode == "first-wrong" and not data.get("noExam"):
                        if page.locator(".review li").count() != 1: problems.append(f"review list should show 1 mistake ({t['id']})")
                        if page.locator(".review .opt.right").count(): problems.append(f"review shows the right option ({t['id']})")
                        page.locator(".retry").click(); page.wait_for_selector(".qbox")
                        rbox = page.locator(".qbox"); rq = shown(rbox, t["test"][int(rbox.get_attribute("data-idx"))])
                        answer(page, rq, rbox, False); page.locator(".nextq").click()
                        page.wait_for_selector(".result")
            if data.get("mixed"):
                page.goto(f"{BASE}/#/s/{a['subject']}"); page.wait_for_selector(".navi")
                page.goto(f"{BASE}/#/a/{a['id']}/mixed"); page.wait_for_selector(".qbox")
                for _ in data["mixed"]:
                    q = shown(page.locator(".qbox"), data["mixed"][int(page.locator(".qbox").get_attribute("data-idx"))])
                    answer_test(page, q, page.locator(".qbox"), True); page.locator(".nextq").click()
                page.wait_for_selector(".result")
            page.goto(f"{BASE}/#/s/{a['subject']}"); page.wait_for_selector(".navi"); page.goto(f"{BASE}/#/a/{a['id']}"); page.wait_for_selector(".sechead.won" if data.get("noExam") else ".stars")
        # typo logic
        r = page.evaluate("""() => { const c = window.__ovbTest.checkText; return [
          c({answer:['spindel']}, 'spindell').status,
          c({answer:['spindel'], strict:true}, 'spindell').status,
          c({answer:['älg']}, 'alg').status,
          c({answer:['1/3'], input:'fraction'}, '1/3').status,
          c({answer:['5'], input:'number'}, '6').status,
          c({answer:['Halland']}, 'halland ').status ] }""")
        if r != ["near", "no", "near", "ok", "no", "ok"]: problems.append(f"checkText unexpected: {r}")
        page.close()
    b.close()

print("ERRORS:", errors or "none")
print("PROBLEMS:", problems or "none")
sys.exit(1 if errors or problems else 0)
