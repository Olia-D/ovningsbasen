"""Walkthrough of the checklist missions (matte-flersteg) and the start/slutkoll.
Solves every mission (self path, with one wrong checklist pick and a peek on stage 3), then once with
'💡 Ledtråd' before each step (helped path). Checks JS errors, horizontal overflow and the stored record.
Usage: python3 -I tests/flersteg.py http://localhost:8765"""
import json, sys, pathlib, re
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8765"
ROOT = pathlib.Path(__file__).resolve().parent.parent
AID = "matte-flersteg"
data = json.loads((ROOT / "content/matte-flersteg.json").read_text())
koll = json.loads((ROOT / "content/matte-problemlosning-koll.json").read_text())
errors, problems = [], []


def last(box): return box.locator(".mstep").last


def ok_fb(box, what):
    fb = last(box).locator(".sfb .fb").last
    if "ok" not in (fb.get_attribute("class") or ""):
        problems.append(f"{what} not accepted: {fb.inner_text()[:100] if fb.count() else 'no feedback'}")


def solve_step(page, st, box):
    k, s = st["kind"], last(box)
    if k == "tap":
        box.locator(f'.story .sent[data-s="{st["answer"][0]}"]').click()
    elif k == "tool":
        s.locator(f'.toolbtn[data-t="{st["answer"]}"]').click()
    elif k == "know":
        for i, r in enumerate(st["rows"]):
            s.locator(f'select[data-k="{i}"]').select_option(label=r["answer"])
        s.locator(".kdone").click()
    elif k == "plan":
        for e in st.get("extra", [])[:1]:   # a wrong tap first: the extra question
            s.locator(".toolbtn[data-i='-1']").first.click()
            if "behövs inte" not in s.locator(".sfb").inner_text() and not st.get("extraWhy"):
                problems.append("plan extra: no 'behövs inte' message")
        flat = [t for it in st["items"] for t in (it if isinstance(it, list) else [it])]
        order = list(range(len(flat)))
        if isinstance(st["items"][0], list) and len(st["items"][0]) > 1:   # any-order group: take the second one first
            order[0], order[1] = order[1], order[0]
        for i in order:
            s.locator(f'.toolbtn[data-i="{i}"]').click()
    elif k == "mark":
        import re as _re
        clean = lambda w: _re.sub(r'^[("\'“]+|[.,!?:;)"\'”]+$', '', w.lower())
        toks = [x.split() for x in CUR["sentences"]]
        for f in st["find"]:
            pt = [clean(w) for w in f["p"].split()]
            key = None
            for si, ws in enumerate(toks):
                for w in range(len(ws) - len(pt) + 1):
                    if all(clean(ws[w + j]) == pt[j] for j in range(len(pt))): key = f"{si}:{w}"; break
                if key: break
            if not key: problems.append(f"mark phrase not in text: {f['p']}"); continue
            s.locator(f'.wbtn[data-k="{key}"]').click()
    elif k == "calcs":
        for i, r in enumerate(st["rows"]):
            a = r["answer"][0]
            inp = s.locator(f'input.cn[data-r="{i}"]')
            if r.get("allowNeg") and a.startswith("-"):
                inp.fill(a[1:]); s.locator(".pm").nth(i if False else 0)  # sign via typing instead
                inp.fill("−" + a[1:])
            else:
                inp.fill(a)
        s.locator(".ccheck").click()
    elif k == "numberline":
        if st.get("askStart"):
            v = st["start"]
            s.locator(".nls").fill(("−" if v < 0 else "") + str(abs(v)))
            s.locator(".setstart").click()
        jumps = st.get("jumps") or st.get("showJumps") or [st["target"] - st["start"]]
        for j in jumps:
            s.locator(f'.dirbtn[data-d="{1 if j > 0 else -1}"]').click()
            s.locator(".jn").fill(str(abs(j)))
            s.locator(".jump").click()
    elif k == "bar":
        for slot, val in st["slots"].items():
            s.locator(f'.chip[data-c="{val}"]').click()
            s.locator(f'[data-slot="{slot}"]').click()
        s.locator(".bmdone").click()
    elif k == "table":
        for i, row in enumerate(st["answer"]):
            for j, v in enumerate(row):
                s.locator(f'select[data-r="{i}"][data-c="{j}"]').select_option(label=v)
        s.locator(".tdone").click()
    ok_fb(box, k)


CUR = {}


def run_mission(page, q, helped=False, stage=1, wrong_ck=False, peek=False):
    CUR["sentences"] = q.get("sentences", [])
    box = page.locator(".qbox")
    prev = None
    for st in q["steps"]:
        if stage >= 2 and st.get("ck") != prev:
            ask = last(box)
            if "ckask" not in (ask.get_attribute("class") or ""):
                problems.append(f"no checklist question before ck{st['ck']}")
            else:
                if peek and stage >= 3:
                    ask.locator(".ckpeek").click()
                    if "?" in box.locator(".msteps.pilot").inner_text() and box.locator(".msteps.pilot li").nth(st["ck"] - 1).inner_text() == "?":
                        problems.append("peek does not show the checklist")
                    peek = False
                if wrong_ck:
                    w = (st["ck"] % 5)  # another question
                    ask.locator(f'.ckbtn[data-k="{w}"]').click()
                    if "fb near" not in ask.locator(".sfb").inner_html():
                        problems.append("wrong checklist pick: no feedback")
                    wrong_ck = False
                    page.wait_for_timeout(950)
                ask.locator(f'.ckbtn[data-k="{st["ck"] - 1}"]').click()
        prev = st.get("ck")
        if helped:
            box.locator(".showme").click()
            hint = last(box).locator(".sfb").inner_text()
            fin = [x for x in q["steps"] if x["kind"] in ("calc", "calcs")]
            if fin and st["kind"] not in ("calcs", "calc") and q["steps"].index(st) < q["steps"].index(fin[-1]):
                a = fin[-1]["rows"][-1]["answer"][0] if "rows" in fin[-1] else fin[-1]["answer"][0]
                if re.search(r"(^|[^\d.])" + re.escape(a.lstrip("-")) + r"(?![\d])", hint) and a.lstrip("-") not in " ".join(q.get("sentences", [])):
                    problems.append(f"Ledtråd reveals the answer {a}: {hint[:80]}")
        solve_step(page, st, box)
        nb = last(box).locator(".nextstep")
        if nb.count() == 0:
            problems.append(f"no next-step button after {st['kind']}: {q['sentences'][:1]}"); return
        page.wait_for_timeout(460)
        nb.click()
    if box.locator(".mdone .fb").count() == 0:
        problems.append(f"mission not completed: {q['sentences'][:1]}")
    if box.locator(".mdone .paper").count() == 0:
        problems.append(f"no notebook card: {q['sentences'][:1]}")
    gate = box.locator(".pgck")
    if gate.count():
        if not page.locator(".nextq").is_disabled(): problems.append("paper gate does not block next")
        gate.check()


with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    for vp in [{"width": 390, "height": 844}, {"width": 1024, "height": 1366}]:
        page = b.new_page(viewport=vp)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: errors.append(f"console {m.type}: {m.text}") if m.type == "error" and "firestore" not in m.text and "ERR_FAILED" not in m.text else None)
        # demos on learn cards
        for t in data["topics"]:
            for i, c in enumerate(t["learn"]):
                page.goto(f"{BASE}/#/s/matte"); page.wait_for_selector(".navi")
                page.goto(f"{BASE}/#/a/{AID}/t/{t['id']}/learn/{i}"); page.wait_for_selector(".card h2")
                if c.get("try") and c["try"].get("type") == "mission":
                    tb = page.locator(".trybox"); page.wait_for_timeout(300)
                    for _ in c["try"]["steps"]:
                        nb = tb.locator(".mstep").last.locator(".nextstep")
                        nb.wait_for(timeout=3000); page.wait_for_timeout(460); nb.click()
                    if tb.locator(".mdone .fb").count() == 0: problems.append(f"demo not completed {t['id']}#{i}")
                    if tb.locator(".mdone .paper dl").count() == 0: problems.append(f"demo has no full notebook card {t['id']}#{i}")
                    if tb.locator(".again").inner_text().strip() != "Titta igen": problems.append("demo retry label")
                sw = page.evaluate("document.documentElement.scrollWidth"); cw = page.evaluate("document.documentElement.clientWidth")
                if sw > cw + 2: problems.append(f"overflow {vp['width']} learn {t['id']}#{i}")
        groups = [(t["id"], t["test"]) for t in data["topics"]] + [("mixed", data["mixed"])]
        for tid, items in groups:
            for helped in (False, True):
                page.goto(f"{BASE}/#/s/matte"); page.wait_for_selector(".navi")
                page.goto(f"{BASE}/#/a/{AID}"); page.wait_for_selector("h1")
                page.goto(f"{BASE}/#/a/{AID}/" + ("mixed" if tid == "mixed" else f"t/{tid}/test")); page.wait_for_selector(".qbox")
                for k in range(len(items)):
                    page.wait_for_timeout(480)
                    q = items[int(page.locator(".qbox").get_attribute("data-idx"))]
                    run_mission(page, q, helped, q.get("ck", 1), wrong_ck=(k == 0 and not helped), peek=(k == 1 and not helped))
                    sw = page.evaluate("document.documentElement.scrollWidth"); cw = page.evaluate("document.documentElement.clientWidth")
                    if sw > cw + 2: problems.append(f"overflow {vp['width']} {tid} m{k+1}")
                    page.locator(".nextq").click()
                page.wait_for_selector(".result")
                txt = page.locator(".result").inner_text()
                if not helped and "Alla helt själv" not in txt: problems.append(f"self run not all self: {tid}: {txt[:60]}")
                if helped and page.locator(".retry").count() == 0: problems.append(f"helped run has no retry: {tid}")
        # stored peeks / checklist misses on the mixed part
        rec = page.evaluate("JSON.parse(localStorage.getItem('ovb-progress-v1')||'{}')")
        items = (rec.get("items") or {})
        pk = [v for k, v in items.items() if k.startswith(AID + "/mixed#") and "peeks" in v]
        if not pk: problems.append("no peeks recorded for the mixed part")
        # start/slutkoll: one try, answered right
        for t in koll["topics"]:
            page.goto(f"{BASE}/#/s/matte"); page.wait_for_selector(".navi")
            page.goto(f"{BASE}/#/a/{koll['id']}/t/{t['id']}/test"); page.wait_for_selector(".qbox")
            for _ in t["test"]:
                page.wait_for_timeout(450)
                q = t["test"][int(page.locator(".qbox").get_attribute("data-idx"))]
                page.locator(".qbox input").first.fill(q["answer"][0] if q.get("input") else q["answer"][1])
                page.locator(".qbox .check, .qbox button[type=submit], .qbox .btn").first.click()
                page.wait_for_timeout(200)
                page.locator(".nextq").click()
            page.wait_for_selector(".result")
            if "4 av 4" not in page.locator(".result").inner_text(): problems.append(f"koll {t['id']}: {page.locator('.result').inner_text()[:80]}")
        page.close()
    b.close()
print("ERRORS:", errors or "none")
print("PROBLEMS:", problems or "none")
sys.exit(1 if errors or problems else 0)
