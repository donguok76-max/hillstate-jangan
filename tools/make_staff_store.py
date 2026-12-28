#!/usr/bin/env python3
"""상가 페이지(store/index.html)를 바탕으로 직원 영업용 페이지를 만든다.

직원 추가: STAFF에 한 줄 추가 후  python3 tools/make_staff_store.py
상가 페이지 내용(호실, 할인 기간 등)이 바뀌었을 때도 다시 실행하면 직원 페이지에 반영된다.
"""
import re
from pathlib import Path

# 주소(jangancentral.com/store/<주소>/), 이름, 직함, 휴대폰
STAFF = [
    ("noh", "노도현", "부장", "010-7103-1031"),
    ("kimty", "김태연", "팀장", "010-8496-2122"),
]

ROOT = Path(__file__).resolve().parent.parent
STORE_TEL = "02-3390-5726"


def swap(html, old, new, count=1):
    """old가 정확히 count번 있을 때만 바꾼다. 원본 구조가 달라지면 멈춘다."""
    found = html.count(old)
    if found != count:
        raise SystemExit(f"원본이 바뀌었습니다({found}번 발견, {count}번이어야 함): {old[:70]}")
    return html.replace(old, new)


def cut(html, pattern):
    html, n = re.subn(pattern, "", html, flags=re.S)
    if n != 1:
        raise SystemExit(f"광고 집계 코드 위치가 바뀌었습니다({n}번 발견): {pattern}")
    return html


def build(html, slug, name, title, tel):
    who = f"{name} {title}"

    # 광고 집계 코드 제거: 직원 영업 방문이 광고 성과에 섞이지 않게
    html = cut(html, r"<!-- Meta Pixel -->.*?<!-- End Meta Pixel -->\n")
    html = cut(html, r"<!-- Danggeun Market Code -->.*?<!-- End Danggeun Market Code -->\n")
    html = cut(html, r"<!-- Danggeun Market Code: .*?<!-- End Danggeun Market Code -->\n")

    # 검색에는 상가 원본 페이지만 나오게
    html = swap(html, '<link rel="canonical" href="https://jangancentral.com/store/">',
                f'<meta property="og:url" content="https://jangancentral.com/store/{slug}/">\n'
                '<meta name="robots" content="noindex">')

    # 이름이 들어가는 자리
    html = swap(html, f"상담 {STORE_TEL}", f"상담 {who} {STORE_TEL}", 3)
    # 큰 버튼은 휴대폰에서 번호가 두 줄로 끊기지 않게 짧게
    html = swap(html, f"☎ 할인 상담 {who} {STORE_TEL}", f"☎ {who} {STORE_TEL}")
    html = swap(html, f'<a class="hd-tel" href="tel:{STORE_TEL}">☎ {STORE_TEL}</a>',
                f'<a class="hd-tel" href="tel:{STORE_TEL}"><small>상담 {who}</small>☎ {STORE_TEL}</a>')
    html = swap(html, "@media (max-width:900px){nav{display:none}}",
                ".hd-tel small{display:block;font-size:12px;font-weight:500;color:#fff;text-align:right;line-height:1.4}\n"
                "@media (max-width:900px){nav{display:none}}\n"
                "@media (max-width:480px){.hd{gap:8px}.brand{font-size:14px}.brand small{font-size:8px;letter-spacing:.08em}"
                ".hd-tel{font-size:14px}.hd-tel small{font-size:11px}}\n"
                ".fab a{justify-content:center}")
    html = swap(html, "<span>할인 상담 · 호실 확인</span>", f"<span>할인 상담 · 호실 확인 · {who}</span>")
    html = swap(html, "<dt>대표전화</dt>", f"<dt>상담 담당 {who}</dt>")
    html = swap(html, f"분양문의 {STORE_TEL}", f"분양문의 {who} {STORE_TEL}")
    html = swap(html, "☎ 할인 상담 전화</a>", f"☎ {who} 전화</a>")

    # 회사 카톡 채널 버튼 → 담당자 휴대폰 문자
    sms = f'href="sms:{STORE_TEL}"'
    html = re.sub(r'<svg class="kk".*?</svg>', "", html, flags=re.S)
    html = swap(html, 'href="https://pf.kakao.com/_CVwxhX/chat" target="_blank" rel="noopener"', sms, 8)
    html = swap(html, "카톡으로 통화 예약", "문자로 상담 신청", 7)
    html = swap(html, "통화 예약</a>\n</div>", "✉ 문자 상담</a>\n</div>")
    html = swap(html, "방문 전 카톡·전화로", "방문 전 문자·전화로")

    # 직원용에는 방문예약 없음(대표님 지시 2026-12-28): 신청 칸, 메뉴, 버튼, 접수 코드 제거
    html = cut(html, r'<section class="sec" id="visit">.*?</section>\n\n')
    html = cut(html, r"/\* visit form \*/\n.*?\n\n(?=footer\{)")
    html = cut(html, r"  // visit form\n.*?\n  \}\);\n(?=  var lb=)")
    html = swap(html, '<a href="#visit">방문예약</a>', "")
    html = swap(html, '        <a class="btn navy" href="#visit">📅 날짜·시간 골라 방문 예약</a>\n', "")
    html = swap(html, '통화 후, 또는 <a href="#visit">방문 예약</a>에서 날짜·시간을 바로 골라 홍보관 방문을 예약합니다.',
                "통화나 문자로 날짜·시간을 정해 홍보관 방문을 예약합니다.")

    # 회사 대표번호가 있는 오피스텔 메인으로 빠지는 링크 제거(대표님 지시 2026-12-28)
    html = swap(html, '<a href="/">오피스텔 안내</a>', "")
    html = swap(html, ' · <a href="/" style="color:#fff">오피스텔 안내 바로가기</a>', "")

    # 이미지 경로(한 단계 아래 폴더)
    html = html.replace('src="img/', 'src="../img/').replace("url('img/", "url('../img/")

    # 전화번호 전체 교체
    html = html.replace(STORE_TEL, tel)
    for left in ("3390", "kakao.com/_", "fbq", "karrot", "visit", "vform", "script.google", '="img/'):
        if left in html:
            raise SystemExit(f"교체되지 않고 남은 내용: {left}")
    return html


def main():
    source = (ROOT / "store/index.html").read_text(encoding="utf-8")
    for slug, name, title, tel in STAFF:
        out = ROOT / "store" / slug / "index.html"
        out.parent.mkdir(exist_ok=True)
        out.write_text(build(source, slug, name, title, tel), encoding="utf-8")
        print(f"{name} {title}: https://jangancentral.com/store/{slug}/")


if __name__ == "__main__":
    main()
