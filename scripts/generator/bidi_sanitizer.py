#!/usr/bin/env python3
"""
Comprehensive Persian RTL, BiDi & Typography Sanitation Engine for HonaQuiz.
- Normalizes Unicode presentation forms (NFKC).
- Fixes reversed parentheses, brackets, and guillemets.
- Replaces Arabic glyphs with Persian equivalents.
- Fixes reversed Arabic/Persian keywords (نّعی -> عیّن, etc.).
- Strips booklet headers, footers, pledges, watermarks, and trailing artifacts.
"""

import re
import unicodedata

PUA_MAP = {
    "\uf070": "π", "\uf061": "α", "\uf062": "β", "\uf074": "θ",
    "\uf0b0": "°", "\uf0a5": "∞", "\uf0ce": "∈", "\uf0cf": "∉",
    "\uf0cc": "⊂", "\uf0cd": "⊆", "\uf0c7": "∩", "\uf0c8": "∪",
    "\uf03d": "=", "\uf02d": "-", "\uf02b": "+", "\uf0b1": "±",
    "\uf0d7": "×", "\uf0f7": "÷", "\uf03c": "<", "\uf03e": ">",
    "\uf0a7": "-", "\uf0d8": " ", "\uf06f": " ", "\u25a1": " ",
    "\u25a0": " ", "\u25aa": " ", "\u25ab": " ", "": " ", "■": " ",
    "□": " ", "•": " "
}

def sanitize_persian_bidi(text: str) -> str:
    if not text:
        return ""
    t = str(text)

    # 1. Unicode Compatibility Decomposition / Composition (NFKC)
    t = unicodedata.normalize("NFKC", t)

    # 2. Map PUA mathematical and special glyphs
    for pua, repl in PUA_MAP.items():
        t = t.replace(pua, repl)

    # 3. Standardize Persian characters
    t = t.replace("ي", "ی").replace("ك", "ک")
    t = t.replace("ۀ", "ه")

    # 4. Remove corrupted glyphs, boxes, and bullet artifacts
    t = re.sub(r"[\u25a0-\u25ff■□•]+", " ", t)

    # 5. Strip booklet pledges, signatures, and footers completely
    t = re.sub(r"(?:اینجانب|داوطلب\s*گرامی|با\s*آگاهی\s*کامل|با\s*شمار[هة]\s*داوطلبی|کنترل\s*درج\s*شده)[\s\S]*", " ", t)
    t = re.sub(r"گ\s*روه\s*علوم\s*انسانی[\s\S]*", " ", t)

    # 6. Strip website watermarks, page numbers, and booklet codes
    t = re.sub(r"forum(?:\.[a-z]+|\s*\.\s*\d+|\s*\d+)?", " ", t, flags=re.IGNORECASE)
    t = re.sub(r"(?:www\.)?(?:konkur|3gaam|sanjesh|kanoon|gaj)\.(?:in|com|org)", " ", t, flags=re.IGNORECASE)
    t = re.sub(r"\b(?:321A|322A|603A)\b", " ", t)
    t = re.sub(r"(?:ﺻﻔﺤﻪ|صفحه)\s*\d+", " ", t)
    t = re.sub(r"[ـ]{3,}", "", t)
    t = re.sub(r"\b(تاريخ|تاریخ|جغرافيا|جغرافیا|روان\s*شناسي|روان\s*شناسی|فلسفه|منطق|اقتصاد|علوم\s*اجتماعي|علوم\s*اجتماعی)\s*$", " ", t)
    t = re.sub(r"\[\s*\]|\(\s*\)|«\s*»", "", t)

    # 7. Fix reversed words and extraction artifacts
    t = re.sub(r":\s*الصّ?حیح\s*نّعی", "عیّن الصحیح:", t)
    t = re.sub(r"نّعی\s*الصّ?حیح\s*:", "عیّن الصحیح:", t)
    t = re.sub(r"نّعی\s*الخطأ\s*:", "عیّن الخطأ:", t)
    t = re.sub(r"نّعی\s*المناسب", "عیّن المناسب", t)
    t = re.sub(r"نّعی\s*ما\s*فیه", "عیّن ما فیه", t)
    t = re.sub(r"\bنّعی\b", "عیّن", t)
    t = re.sub(r"\bنّعـی\b", "عیّن", t)
    t = re.sub(r"\bکدا\s+", "کدام ", t)
    t = re.sub(r"\bکدا\s*م\b", "کدام", t)

    # 8. Fix item markers like ((الف)) -> (الف), (الف12,000 -> (الف) 12,000
    t = re.sub(r"«\s*\(?\s*(الف|[بجدهـو])\s*\)?\s*»", r"«\1»", t)
    t = re.sub(r"\(\s*«?\s*(الف|[بجدهـو])\s*»?\s*\)", r"(\1)", t)
    t = re.sub(r"[«»]\s*(الف|[بجدهـو])\s*[«»]", r"«\1»", t)
    t = re.sub(r"[\(\)]\s*(الف|[بجدهـو])\s*[\(\)]", r"(\1)", t)
    t = re.sub(r"\(\s*\(\s*(الف|[بجدهـو])\s*\)\s*\)", r"(\1)", t)
    t = re.sub(r"\)\s*\(\s*(الف|[بجدهـو])\s*\)\)", r" (\1)", t)
    t = re.sub(r"\(\s*(الف|[بجدهـو])\s*\)\)\)", r"(\1)", t)
    t = re.sub(r"\((الف|[بجدهـو])(?=\d)", r"(\1) ", t)
    t = re.sub(r"(?<![\(\«\[])\b(الف|[بجدهـو])\s*[\)]", r"(\1)", t)
    t = re.sub(r"[\(]\s*(الف|[بجدهـو])\b(?![\)\»\]])", r"(\1)", t)

    # 9. Fix reversed parentheses repeatedly: )متن( -> (متن)
    for _ in range(5):
        t_new = re.sub(r"\)\s*([^\(\)]+?)\s*\(", r"(\1)", t)
        if t_new == t:
            break
        t = t_new

    # 10. Fix reversed brackets repeatedly: ]متن[ -> [متن]
    for _ in range(5):
        t_new = re.sub(r"\]\s*([^\[\]]+?)\s*\[", r"[\1]", t)
        if t_new == t:
            break
        t = t_new

    # 11. Fix reversed & mismatched guillemets repeatedly: »متن« -> «متن», «متن« -> «متن», »متن» -> «متن»
    for _ in range(5):
        t_new = re.sub(r"»\s*([^«»\n]+?)\s*«", r"«\1»", t)
        t_new = re.sub(r"«\s*([^«»\n]+?)\s*«", r"«\1»", t_new)
        t_new = re.sub(r"»\s*([^«»\n]+?)\s*»", r"«\1»", t_new)
        if t_new == t:
            break
        t = t_new

    # 13. Clean up newlines, tabs, and multiple spaces
    t = re.sub(r"[\r\n\t]+", " ", t)
    t = re.sub(r"\s{2,}", " ", t)

    # 14. Clean up punctuation spacing and lonely boundary brackets
    t = re.sub(r"\s+([،؛:؟!.,])", r"\1", t)
    t = re.sub(r"([،؛:؟!.,])(?=[^\s\d\)\«\]])", r"\1 ", t)
    t = re.sub(r"\s*\(\s*$", "", t)
    t = re.sub(r"^\s*\)\s*", "", t)

    return t.strip()

if __name__ == "__main__":
    sample = "نّعی الخطأ: 1( متن اول forum.konkur.in 321A صفحه 5"
    print("Sanitized sample:", sanitize_persian_bidi(sample))
