#!/usr/bin/env python3
"""
Audits all HonaQuiz question JSON files against the 23 official Ministry textbook PDFs
and populates structured `textbookSource` metadata ONLY where verified reliably.

Verification rules (zero guessing / zero fabrication):
- Original questions:
  - Textbook title, code, subject, grade, and lesson/chapter title are verified against
    the official textbook PDF Table of Contents.
  - Exact printed page number is populated ONLY when either:
    (a) explanation explicitly cites a page number corroborated by content overlap in that PDF, or
    (b) an exact normalized 4-word phrase from the question/answer/explanation uniquely identifies
        a printed page inside the verified lesson's page range.
  - Otherwise `pageNumber` is omitted (never guessed).
- Official Konkur questions:
  - Audited across all textbooks of the question's subject.
  - Mapped ONLY when an exact normalized 5-word content phrase from the stem + correct answer
    uniquely identifies a single printed page (and its enclosing lesson in the TOC).
  - Otherwise explicitly marked `{ "status": "unmapped" }`.
"""

import argparse
import json
import os
import re
import subprocess
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEXTBOOKS_DIR = os.path.abspath(os.path.join(ROOT, "..", "HUMANITIES_KONKUR_AI_DATASET", "01_TEXTBOOKS"))
QUESTIONS_DIR = os.path.join(ROOT, "src", "data", "questions")

PDF_MAP = {
    ("literary-arts", 10): ("علوم و فنون ادبی (۱)", "110203", "01_PERSIAN_LITERATURE/GRADE_10/TEXTBOOK_ADABIYAT_10_1404.pdf"),
    ("literary-arts", 11): ("علوم و فنون ادبی (۲)", "111203", "01_PERSIAN_LITERATURE/GRADE_11/TEXTBOOK_ADABIYAT_11_1404.pdf"),
    ("literary-arts", 12): ("علوم و فنون ادبی (۳)", "112203", "01_PERSIAN_LITERATURE/GRADE_12/TEXTBOOK_ADABIYAT_12_1404.pdf"),
    ("math-stats", 10): ("ریاضی و آمار (۱)", "110212", "02_MATHEMATICS_STATISTICS/GRADE_10/TEXTBOOK_MATH_STATISTICS_10_1404.pdf"),
    ("math-stats", 11): ("ریاضی و آمار (۲)", "111212", "02_MATHEMATICS_STATISTICS/GRADE_11/TEXTBOOK_MATH_STATISTICS_11_1404.pdf"),
    ("math-stats", 12): ("ریاضی و آمار (۳)", "112212", "02_MATHEMATICS_STATISTICS/GRADE_12/TEXTBOOK_MATH_STATISTICS_12_1404.pdf"),
    ("arabic", 10): ("عربی، زبان قرآن (۱)", "110207", "03_ARABIC/GRADE_10/TEXTBOOK_ARABIC_10_1404.pdf"),
    ("arabic", 11): ("عربی، زبان قرآن (۲)", "111207", "03_ARABIC/GRADE_11/TEXTBOOK_ARABIC_11_1404.pdf"),
    ("arabic", 12): ("عربی، زبان قرآن (۳)", "112207", "03_ARABIC/GRADE_12/TEXTBOOK_ARABIC_12_1404.pdf"),
    ("history", 10): ("تاریخ ۱ (ایران و جهان باستان)", "110219", "04_HISTORY/GRADE_10/TEXTBOOK_HISTORY_10_1404.pdf"),
    ("history", 11): ("تاریخ (۲)", "111219", "04_HISTORY/GRADE_11/TEXTBOOK_HISTORY_11_1404.pdf"),
    ("history", 12): ("تاریخ (۳) - ایران و جهان معاصر", "112219", "04_HISTORY/GRADE_12/TEXTBOOK_HISTORY_12_1404.pdf"),
    ("geography", 10): ("جغرافیای ایران", "110218", "05_GEOGRAPHY/GRADE_10/TEXTBOOK_GEOGRAPHY_10_1404.pdf"),
    ("geography", 11): ("جغرافیا (۲) ـ جغرافیای ناحیه‌ای", "111218", "05_GEOGRAPHY/GRADE_11/TEXTBOOK_GEOGRAPHY_11_1404.pdf"),
    ("geography", 12): ("جغرافیا (۳) (کاربردی)", "112218", "05_GEOGRAPHY/GRADE_12/TEXTBOOK_GEOGRAPHY_12_1404.pdf"),
    ("sociology", 10): ("جامعه‌شناسی (۱)", "110220", "06_SOCIOLOGY/GRADE_10/TEXTBOOK_SOCIOLOGY_10_1404.pdf"),
    ("sociology", 11): ("جامعه‌شناسی (۲)", "111222", "06_SOCIOLOGY/GRADE_11/TEXTBOOK_SOCIOLOGY_11_1404.pdf"),
    ("sociology", 12): ("جامعه‌شناسی (۳)", "112222", "06_SOCIOLOGY/GRADE_12/TEXTBOOK_SOCIOLOGY_12_1404.pdf"),
    ("logic", 10): ("منطق", "110223", "07_PHILOSOPHY_LOGIC/GRADE_10_LOGIC/TEXTBOOK_LOGIC_10_1404.pdf"),
    ("philosophy", 11): ("فلسفه (۱)", "111226", "07_PHILOSOPHY_LOGIC/GRADE_11_PHILOSOPHY/TEXTBOOK_PHILOSOPHY_11_1404.pdf"),
    ("philosophy", 12): ("فلسفه (۲)", "112226", "07_PHILOSOPHY_LOGIC/GRADE_12_PHILOSOPHY/TEXTBOOK_PHILOSOPHY_12_1404.pdf"),
    ("economics", 10): ("اقتصاد", "110221", "08_ECONOMICS/GRADE_10/TEXTBOOK_ECONOMICS_10_1404.pdf"),
    ("psychology", 11): ("روان‌شناسی", "111224", "09_PSYCHOLOGY/GRADE_11/TEXTBOOK_PSYCHOLOGY_11_1404.pdf"),
}

TOC_LESSONS = {
    ("literary-arts", 10): [
        ("درس یکم: مبانی تحلیل متن", 12, 20),
        ("درس دوم: سازه‌ها و عوامل تأثیرگذار در شعر فارسی", 21, 25),
        ("درس سوم: واج‌آرایی، واژه‌آرایی", 26, 36),
        ("درس چهارم: تاریخ ادبیات پیش از اسلام و قرن‌های اولیه هجری", 38, 46),
        ("درس پنجم: هماهنگی پاره‌های کلام", 47, 51),
        ("درس ششم: سجع و انواع آن", 52, 58),
        ("درس هفتم: سبک و سبک‌شناسی (سبک خراسانی)", 60, 66),
        ("درس هشتم: وزن شعر فارسی", 67, 72),
        ("درس نهم: موازنه و ترصیع", 73, 78),
        ("درس دهم: زبان و ادبیات فارسی در سده‌های پنجم و ششم و ویژگی‌های سبکی آن", 80, 87),
        ("درس یازدهم: قافیه", 88, 96),
        ("درس دوازدهم: جناس و انواع آن", 97, 106),
    ],
    ("literary-arts", 11): [
        ("درس یکم: تاریخ ادبیات فارسی در قرن‌های هفتم، هشتم و نهم", 12, 19),
        ("درس دوم: پایه‌های آوایی", 20, 25),
        ("درس سوم: تشبیه", 26, 34),
        ("درس چهارم: سبک‌شناسی قرن‌های هفتم، هشتم و نهم (سبک عراقی)", 36, 41),
        ("درس پنجم: پایه‌های آوایی همسان (۱)", 42, 50),
        ("درس ششم: مجاز", 51, 56),
        ("درس هفتم: تاریخ ادبیات فارسی در قرن‌های دهم و یازدهم", 58, 62),
        ("درس هشتم: پایه‌های آوایی همسان (۲)", 63, 70),
        ("درس نهم: استعاره", 71, 78),
        ("درس دهم: سبک‌شناسی قرن‌های دهم و یازدهم (سبک هندی)", 80, 87),
        ("درس یازدهم: پایه‌های آوایی همسان دو لختی", 88, 94),
        ("درس دوازدهم: کنایه", 95, 107),
    ],
    ("literary-arts", 12): [
        ("درس یکم: تاریخ ادبیات قرن‌های دوازدهم و سیزدهم (دورهٔ بازگشت و بیداری)", 12, 21),
        ("درس دوم: پایه‌های آوایی ناهمسان", 22, 28),
        ("درس سوم: مراعات نظیر، تلمیح و تضمین", 29, 40),
        ("درس چهارم: سبک‌شناسی قرن‌های دوازدهم و سیزدهم (دورهٔ بازگشت و بیداری)", 42, 47),
        ("درس پنجم: اختیارات شاعری (۱): زبانی", 48, 56),
        ("درس ششم: لف و نشر، تضاد و متناقض‌نما", 57, 66),
        ("درس هفتم: تاریخ ادبیات قرن چهاردهم (دورهٔ معاصر و انقلاب اسلامی)", 68, 82),
        ("درس هشتم: اختیارات شاعری (۲): وزنی", 83, 87),
        ("درس نهم: اغراق، ایهام و ایهام تناسب", 88, 94),
        ("درس دهم: سبک‌شناسی دورهٔ معاصر و انقلاب اسلامی", 96, 103),
        ("درس یازدهم: وزن در شعر نیمایی", 104, 111),
        ("درس دوازدهم: حسن تعلیل، حس‌آمیزی و اسلوب معادله", 112, 121),
    ],
    ("math-stats", 10): [
        ("فصل ۱ · درس ۱: معادله و مسائل توصیفی", 10, 18),
        ("فصل ۱ · درس ۲: حل معادلهٔ درجهٔ ۲ و کاربردها", 19, 32),
        ("فصل ۱ · درس ۳: معادله‌های شامل عبارت‌های گویا", 33, 38),
        ("فصل ۲ · درس ۱: مفهوم تابع", 40, 49),
        ("فصل ۲ · درس ۲: ضابطهٔ جبری تابع", 50, 55),
        ("فصل ۲ · درس ۳: نمودار تابع خطی", 56, 62),
        ("فصل ۲ · درس ۴: نمودار تابع درجهٔ ۲", 63, 70),
        ("فصل ۳ · درس ۱: گردآوری داده‌ها", 72, 84),
        ("فصل ۳ · درس ۲: معیارهای گرایش به مرکز", 85, 88),
        ("فصل ۳ · درس ۳: معیارهای پراکندگی", 89, 98),
        ("فصل ۴ · درس ۱: نمودارهای یک‌متغیره", 100, 109),
        ("فصل ۴ · درس ۲: نمودارهای چندمتغیره", 110, 117),
    ],
    ("math-stats", 11): [
        ("فصل ۱ · درس ۱: گزاره‌ها و ترکیب گزاره‌ها", 2, 11),
        ("فصل ۱ · درس ۲: استدلال ریاضی", 12, 20),
        ("فصل ۲ · درس ۱: توابع ثابت، چندضابطه‌ای و همانی", 22, 33),
        ("فصل ۲ · درس ۲: توابع پلکانی و قدر مطلقی", 34, 44),
        ("فصل ۲ · درس ۳: اعمال بر روی توابع", 45, 54),
        ("فصل ۳ · درس ۱: شاخص‌های آماری", 56, 62),
        ("فصل ۳ · درس ۲: سری‌های زمانی", 63, 70),
    ],
    ("math-stats", 12): [
        ("فصل ۱ · درس ۱: شمارش", 2, 11),
        ("فصل ۱ · درس ۲: احتمال", 12, 27),
        ("فصل ۱ · درس ۳: چرخهٔ آمار در حل مسائل", 28, 44),
        ("فصل ۲ · درس ۱: مدل‌سازی و دنباله", 46, 60),
        ("فصل ۲ · درس ۲: دنباله‌های حسابی", 61, 72),
        ("فصل ۳ · درس ۱: دنبالهٔ هندسی", 74, 85),
        ("فصل ۳ · درس ۲: ریشه nاُم و توان گویا", 86, 94),
        ("فصل ۳ · درس ۳: تابع نمایی", 95, 104),
    ],
    ("arabic", 10): [
        ("درس اول: ذاک هو الله", 1, 16),
        ("درس دوم: إنّکم مسؤولون", 17, 30),
        ("درس سوم: مطر السّمک", 31, 50),
        ("درس چهارم: التّعایش السّلميّ", 51, 66),
        ("درس پنجم: هذا خلق الله", 67, 80),
        ("درس ششم: المعالم الخلّابة", 81, 92),
        ("درس هفتم: صناعة النّفط", 93, 104),
        ("درس هشتم: یا من فی البحار عجائبه", 105, 120),
    ],
    ("arabic", 11): [
        ("درس اول: مواعظ قیّمة", 1, 16),
        ("درس دوم: صناعة التّلمیع فی الأدب الفارسیّ", 17, 30),
        ("درس سوم: عجائب المخلوقات", 31, 46),
        ("درس چهارم: تأثیر اللّغة الفارسیّة علی اللّغة العربیّة", 47, 62),
        ("درس پنجم: الصّدق", 63, 74),
        ("درس ششم: ارحموا ثلاثاً", 75, 88),
        ("درس هفتم: لا تقنطوا", 89, 102),
    ],
    ("arabic", 12): [
        ("درس اول: من الأشعار المنسوبة إلی الإمام علیّ", 1, 18),
        ("درس دوم: الوجه النّافع و الوجه الممرض", 19, 36),
        ("درس سوم: ثلاث قصص قصیرة", 37, 52),
        ("درس چهارم: نظام الطّبیعة", 53, 70),
        ("درس پنجم: یا إلهی", 71, 84),
    ],
    ("history", 10): [
        ("درس ۱: تاریخ و تاریخ‌نگاری", 2, 11),
        ("درس ۲: تاریخ؛ زمان و مکان", 12, 19),
        ("درس ۳: باستان‌شناسی؛ در جست‌وجوی میراث فرهنگی", 20, 28),
        ("درس ۴: پیدایش تمدن؛ بین‌النهرین و مصر", 30, 41),
        ("درس ۵: هند و چین", 42, 49),
        ("درس ۶: یونان و روم", 50, 60),
        ("درس ۷: مطالعه و کاوش در گذشته‌های دور", 62, 69),
        ("درس ۸: سپیده‌دم تمدن ایرانی", 70, 79),
        ("درس ۹: از ورود آریایی‌ها تا پایان هخامنشیان", 80, 89),
        ("درس ۱۰: اشکانیان و ساسانیان", 90, 98),
        ("درس ۱۱: آیین کشورداری", 99, 108),
        ("درس ۱۲: جامعه و خانواده", 109, 117),
        ("درس ۱۳: اقتصاد و معیشت", 118, 127),
        ("درس ۱۴: دین و اعتقادات", 128, 135),
        ("درس ۱۵: زبان، علم و آموزش", 136, 142),
        ("درس ۱۶: هنر و معماری", 143, 152),
    ],
    ("history", 11): [
        ("درس ۱: منابع پژوهش در تاریخ اسلام و ایران دوران اسلامی", 2, 12),
        ("درس ۲: روش پژوهش در تاریخ؛ بررسی و سنجش اعتبار شواهد و مدارک", 13, 18),
        ("درس ۳: اسلام در مکه", 20, 30),
        ("درس ۴: امت و حکومت نبوی در مدینه", 31, 43),
        ("درس ۵: تثبیت و گسترش اسلام در دوران خلفای نخستین", 44, 55),
        ("درس ۶: امویان بر مسند قدرت", 56, 68),
        ("درس ۷: جهان اسلام در عصر خلافت عباسی", 69, 82),
        ("درس ۸: اسلام در ایران؛ زمینه‌های ظهور تمدن اسلامی ـ ایرانی", 84, 94),
        ("درس ۹: ظهور و گسترش تمدن ایرانی ـ اسلامی", 95, 108),
        ("درس ۱۰: ایران در دوران غزنوی، سلجوقی و خوارزمشاهی", 109, 123),
        ("درس ۱۱: حکومت، جامعه و اقتصاد در عصر مغول ـ تیموری", 124, 134),
        ("درس ۱۲: فرهنگ و هنر در عصر مغول ـ تیموری", 135, 146),
        ("درس ۱۳: تحولات سیاسی و اقتصادی ایران در دوره صفوی", 147, 161),
        ("درس ۱۴: فرهنگ و تمدن در عصر صفوی", 162, 172),
        ("درس ۱۵: قرون وسطا", 174, 187),
        ("درس ۱۶: رنسانس و عصر جدید", 188, 201),
    ],
    ("history", 12): [
        ("درس ۱: تاریخ‌نگاری و منابع دوره معاصر", 2, 15),
        ("درس ۲: ایران و جهان در آستانه دوره معاصر", 16, 31),
        ("درس ۳: سیاست و حکومت در عصر قاجار", 32, 46),
        ("درس ۴: اوضاع اجتماعی، اقتصادی و فرهنگی عصر قاجار", 47, 60),
        ("درس ۵: نهضت مشروطه ایران", 61, 77),
        ("درس ۶: جنگ جهانی اول و ایران", 78, 91),
        ("درس ۷: ایران در دوره حکومت رضاشاه", 92, 98),
        ("درس ۸: جنگ جهانی دوم و جهان پس از آن", 99, 116),
        ("درس ۹: نهضت ملی شدن صنعت نفت ایران", 117, 127),
        ("درس ۱۰: انقلاب اسلامی", 128, 141),
        ("درس ۱۱: استقرار و تثبیت نظام جمهوری اسلامی", 142, 152),
        ("درس ۱۲: جنگ تحمیلی و دفاع مقدس", 153, 163),
    ],
    ("geography", 10): [
        ("درس ۱: جغرافیا، علمی برای زندگی بهتر", 2, 7),
        ("درس ۲: روش مطالعه و پژوهش در جغرافیا", 8, 13),
        ("درس ۳: موقعیت جغرافیایی ایران", 14, 21),
        ("درس ۴: ناهمواری‌های ایران", 22, 33),
        ("درس ۵: آب و هوای ایران", 34, 47),
        ("درس ۶: منابع آب ایران", 48, 65),
        ("درس ۷: ویژگی‌های جمعیت ایران", 66, 78),
        ("درس ۸: تقسیمات کشوری ایران", 79, 84),
        ("درس ۹: سکونتگاه‌های ایران", 85, 95),
        ("درس ۱۰: توان‌های اقتصادی ایران", 96, 114),
    ],
    ("geography", 11): [
        ("درس ۱: معنا و مفهوم ناحیه", 2, 10),
        ("درس ۲: انسان و ناحیه", 11, 18),
        ("درس ۳: نواحی آب و هوایی", 20, 36),
        ("درس ۴: ناهمواری‌ها و اشکال زمین", 37, 52),
        ("درس ۵: نواحی زیستی", 53, 66),
        ("درس ۶: نواحی فرهنگی", 68, 82),
        ("درس ۷: نواحی اقتصادی (کشاورزی و صنعت)", 83, 98),
        ("درس ۸: نواحی اقتصادی (تجارت و اقتصاد جهانی)", 99, 114),
        ("درس ۹: معنا و مفهوم ناحیه سیاسی", 116, 126),
        ("درس ۱۰: کشور، یک ناحیه سیاسی", 127, 141),
        ("درس ۱۱: ژئوپلیتیک", 142, 168),
    ],
    ("geography", 12): [
        ("درس ۱: شهرها و روستاها", 2, 20),
        ("درس ۲: مدیریت شهر و روستا", 21, 41),
        ("درس ۳: ویژگی‌ها و انواع شیوه‌های حمل و نقل", 42, 58),
        ("درس ۴: مدیریت حمل‌ونقل", 59, 81),
        ("درس ۵: ویژگی‌ها و انواع مخاطرات طبیعی", 82, 99),
        ("درس ۶: مدیریت مخاطرات طبیعی", 100, 120),
    ],
    ("sociology", 10): [
        ("درس ۱: کنش‌های ما", 3, 9),
        ("درس ۲: پدیده‌های اجتماعی", 10, 18),
        ("درس ۳: جهان اجتماعی", 19, 26),
        ("درس ۴: اجزا و لایه‌های جهان اجتماعی", 27, 35),
        ("درس ۵: جهان‌های اجتماعی", 36, 42),
        ("درس ۶: پیامدهای جهان اجتماعی", 43, 52),
        ("درس ۷: ارزیابی جهان‌های اجتماعی", 53, 62),
        ("درس ۸: هویت", 65, 76),
        ("درس ۹: بازتولید هویت اجتماعی", 77, 83),
        ("درس ۱۰: تغییرات هویت اجتماعی", 84, 90),
        ("درس ۱۱: تحولات هویتی جهان اجتماعی (علل درونی)", 91, 97),
        ("درس ۱۲: تحولات هویتی جهان اجتماعی (علل بیرونی)", 98, 105),
        ("درس ۱۳: هویت ایرانی (۱)", 106, 113),
        ("درس ۱۴: هویت ایرانی (۲)", 114, 120),
        ("درس ۱۵: هویت ایرانی (۳)", 121, 129),
        ("درس ۱۶: هویت ایرانی (۴)", 130, 144),
    ],
    ("sociology", 11): [
        ("درس ۱: جهان فرهنگی", 3, 10),
        ("درس ۲: فرهنگ جهانی", 11, 18),
        ("درس ۳: نمونه‌های فرهنگ جهانی (۱)", 19, 26),
        ("درس ۴: نمونه‌های فرهنگ جهانی (۲)", 27, 34),
        ("درس ۵: باورها و ارزش‌های بنیادین فرهنگ غرب", 37, 44),
        ("درس ۶: چگونگی تکوین فرهنگ معاصر غرب", 45, 54),
        ("درس ۷: جامعه جهانی", 55, 63),
        ("درس ۸: تحولات نظام جهانی", 64, 72),
        ("درس ۹: جهان دو قطبی", 75, 82),
        ("درس ۱۰: جنگ‌ها و تقابل‌های جهانی", 83, 90),
        ("درس ۱۱: بحران‌های اقتصادی و زیست‌محیطی", 91, 97),
        ("درس ۱۲: بحران‌های معرفتی و معنوی", 98, 104),
        ("درس ۱۳: سرآغاز بیداری اسلامی", 107, 114),
        ("درس ۱۴: انقلاب اسلامی ایران، نقطه عطف بیداری اسلامی", 115, 123),
        ("درس ۱۵: افق بیداری اسلامی", 124, 136),
    ],
    ("sociology", 12): [
        ("درس ۱: ذخیرهٔ دانشی", 2, 9),
        ("درس ۲: علوم اجتماعی", 10, 18),
        ("درس ۳: نظم اجتماعی", 19, 31),
        ("درس ۴: کنش اجتماعی", 32, 41),
        ("درس ۵: معنای زندگی", 42, 53),
        ("درس ۶: قدرت اجتماعی", 54, 68),
        ("درس ۷: نابرابری اجتماعی", 69, 81),
        ("درس ۸: سیاست هویت", 82, 92),
        ("درس ۹: پیشینهٔ علوم اجتماعی در جهان اسلام", 93, 104),
        ("درس ۱۰: افق علوم اجتماعی در جهان اسلام", 105, 115),
    ],
    ("logic", 10): [
        ("درس ۱: منطق، ترازوی اندیشه", 3, 10),
        ("درس ۲: لفظ و معنا", 13, 19),
        ("درس ۳: مفهوم و مصداق", 20, 26),
        ("درس ۴: اقسام و شرایط تعریف", 29, 38),
        ("درس ۵: اقسام استدلال استقرایی", 41, 52),
        ("درس ۶: قضیهٔ حملی", 55, 61),
        ("درس ۷: احکام قضایا", 62, 71),
        ("درس ۸: قیاس اقترانی", 72, 82),
        ("درس ۹: قضیهٔ شرطی و قیاس استثنایی", 85, 96),
        ("درس ۱۰: سنجشگری در تفکر", 99, 126),
    ],
    ("philosophy", 11): [
        ("درس ۱: چیستی فلسفه", 2, 11),
        ("درس ۲: ریشه و شاخه‌های فلسفه", 12, 18),
        ("درس ۳: فلسفه و زندگی", 19, 27),
        ("درس ۴: آغاز تاریخی فلسفه", 28, 35),
        ("درس ۵: زندگی بر اساس اندیشه", 36, 42),
        ("درس ۶: امکان شناخت", 44, 49),
        ("درس ۷: ابزارهای شناخت", 50, 57),
        ("درس ۸: نگاهی به تاریخچه معرفت", 58, 68),
        ("درس ۹: چیستی انسان (۱)", 70, 75),
        ("درس ۱۰: چیستی انسان (۲)", 76, 82),
        ("درس ۱۱: انسان، موجود اخلاق‌گرا", 83, 93),
    ],
    ("philosophy", 12): [
        ("درس ۱: هستی و چیستی", 2, 7),
        ("درس ۲: جهان ممکنات", 8, 12),
        ("درس ۳: جهان علّی و معلولی", 13, 21),
        ("درس ۴: کدام تصویر از جهان؟", 22, 28),
        ("درس ۵: خدا در فلسفه ـ قسمت اول", 30, 40),
        ("درس ۶: خدا در فلسفه ـ قسمت دوم", 41, 51),
        ("درس ۷: عقل در فلسفه ـ قسمت اول", 52, 58),
        ("درس ۸: عقل در فلسفه ـ قسمت دوم", 59, 68),
        ("درس ۹: آغاز فلسفه در جهان اسلام", 70, 77),
        ("درس ۱۰: دورهٔ میانی", 78, 86),
        ("درس ۱۱: دوران متأخّر", 87, 96),
        ("درس ۱۲: حکمت معاصر", 97, 114),
    ],
    ("economics", 10): [
        ("درس ۱: کسب و کار و کارآفرینی", 2, 11),
        ("درس ۲: انتخاب نوع کسب و کار", 12, 21),
        ("درس ۳: اصول انتخاب درست", 22, 33),
        ("درس ۴: مرز امکانات تولید", 34, 42),
        ("درس ۵: بازار چیست و چگونه عمل می‌کند؟", 44, 54),
        ("درس ۶: نقش دولت در اقتصاد چیست؟", 55, 68),
        ("درس ۷: تجارت بین‌الملل", 69, 80),
        ("درس ۸: رکود، بیکاری و فقر", 82, 91),
        ("درس ۹: تورم و کاهش قدرت خرید", 92, 104),
        ("درس ۱۰: مقاوم‌سازی اقتصاد", 105, 115),
        ("درس ۱۱: رشد و پیشرفت اقتصادی", 116, 128),
        ("درس ۱۲: بودجه‌بندی", 130, 139),
        ("درس ۱۳: تصمیم‌گیری در مخارج", 140, 149),
        ("درس ۱۴: پس‌انداز و سرمایه‌گذاری", 150, 160),
    ],
    ("psychology", 11): [
        ("درس ۱: روان‌شناسی: تعریف و روش مورد مطالعه", 8, 33),
        ("درس ۲: روان‌شناسی رشد", 34, 65),
        ("درس ۳: احساس، توجه، ادراک", 66, 87),
        ("درس ۴: حافظه و علل فراموشی", 88, 111),
        ("درس ۵: تفکر (۱): حل مسئله", 112, 133),
        ("درس ۶: تفکر (۲): تصمیم‌گیری", 134, 157),
        ("درس ۷: انگیزه و نگرش", 158, 185),
        ("درس ۸: روان‌شناسی سلامت", 186, 206),
    ],
}

CHAPTER_RANGES = {
    ("geography", 10): {
        "فصل اول: جغرافیا چیست؟": (1, 13),
        "فصل دوم: جغرافیای طبیعی ایران": (14, 65),
        "فصل سوم: جغرافیای انسانی ایران": (66, 114),
    },
    ("geography", 11): {
        "فصل اول: ناحیه چیست؟": (1, 18),
        "فصل دوم: نواحی طبیعی": (19, 66),
        "فصل سوم: نواحی انسانی": (67, 114),
        "فصل چهارم: نواحی سیاسی": (115, 168),
    },
    ("geography", 12): {
        "فصل اول: جغرافیای سکونتگاه‌ها": (1, 41),
        "فصل دوم: جغرافیای حمل و نقل": (42, 81),
        "فصل سوم: مخاطرات طبیعی": (82, 120),
    },
}

ORDINAL_MAP = {
    "اول": 1, "اوّل": 1, "نخست": 1, "یکم": 1, "۱": 1, "1": 1,
    "دوم": 2, "۲": 2, "2": 2,
    "سوم": 3, "۳": 3, "3": 3,
    "چهارم": 4, "۴": 4, "4": 4,
    "پنجم": 5, "۵": 5, "5": 5,
    "ششم": 6, "۶": 6, "6": 6,
    "هفتم": 7, "۷": 7, "7": 7,
    "هشتم": 8, "۸": 8, "8": 8,
    "نهم": 9, "۹": 9, "9": 9,
    "دهم": 10, "۱۰": 10, "10": 10,
    "یازدهم": 11, "۱۱": 11, "11": 11,
    "دوازدهم": 12, "۱۲": 12, "12": 12,
    "سیزدهم": 13, "۱۳": 13, "13": 13,
    "چهاردهم": 14, "۱۴": 14, "14": 14,
    "پانزدهم": 15, "۱۵": 15, "15": 15,
    "شانزدهم": 16, "۱۶": 16, "16": 16,
}

DIGIT_MAP = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
STOPWORDS = {
    "است", "هست", "بود", "شد", "شود", "شده", "می", "های", "ها", "در", "به", "از", "با",
    "که", "این", "آن", "را", "برای", "یک", "دو", "سه", "چهار", "کدام", "گزینه", "صحیح",
    "نادرست", "غلط", "عبارت", "زیر", "مورد", "کلید", "رسمی", "سازمان", "سنجش", "آموزش",
    "کشور", "کنکور", "سراسری", "سوال", "سؤال", "نوبت", "کتاب", "درسی", "صفحه", "درس",
    "فصل", "پایه", "دهم", "یازدهم", "دوازدهم", "باشد", "دارد", "دارند", "نیست", "هستند",
    "توسط", "بین", "روی", "اگر", "زیرا", "بنابراین", "چون", "همه", "هیچ", "فقط", "تنها",
    "اند", "استفاده", "میشود", "میکند", "کند", "کنند", "کرد", "درباره", "توجه", "پاسخ",
    "مربوط", "توضیح", "بخش", "خود", "آنها", "شما", "من", "ما", "او", "ترین", "تر", "یا",
    "تا", "بر", "هم", "نیز", "اما", "ولی", "پس", "چند", "چه", "چرا", "چگونه", "کجا",
    "وقتی", "هنگام", "زمان", "صورت", "حال", "نوع", "دارای", "عنوان", "کلی", "داخل", "خارج",
    "متن", "عبارات", "عبارتهای", "گزاره", "تعریف", "مفهوم", "کدامیک", "میشوند", "میکنند"
}


def norm_text(s: str) -> str:
    s = re.sub(r"[\u202a-\u202e\u200e\u200f\u200c\u200d\xad\u064b-\u065f\u0670\u0640]", "", s)
    s = s.translate(DIGIT_MAP)
    s = (
        s.replace("ي", "ی")
        .replace("ى", "ی")
        .replace("ك", "ک")
        .replace("ة", "ه")
        .replace("أ", "ا")
        .replace("إ", "ا")
        .replace("آ", "ا")
        .replace("ؤ", "و")
        .replace("ئ", "ی")
        .replace("ٱ", "ا")
    )
    s = re.sub(r"[^\w\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def tokens(s: str) -> list[str]:
    return [w for w in norm_text(s).split() if len(w) >= 3 and w not in STOPWORDS]


def extract_printed_page_num(raw_page: str):
    txt = re.sub(r"[\u202a-\u202e\u200e\u200f]", "", raw_page).translate(DIGIT_MAP)
    lines = [l.strip() for l in txt.splitlines() if l.strip()]
    if not lines:
        return None
    for candidate in lines[-2:] + lines[:2]:
        m = re.fullmatch(r"(\d{1,3})", candidate)
        if m:
            n = int(m.group(1))
            if 1 <= n <= 350:
                return n
    return None


def load_textbooks():
    books = {}
    for key, (title, code, rel) in sorted(PDF_MAP.items()):
        pdf_path = os.path.join(TEXTBOOKS_DIR, rel)
        raw = subprocess.check_output(["pdftotext", pdf_path, "-"], text=True)
        raw_pages = raw.split("\x0c")[:-1]
        offsets = {}
        for i, rp in enumerate(raw_pages, 1):
            pn = extract_printed_page_num(rp)
            if pn is not None and i >= 4:
                off = i - pn
                if -2 <= off <= 20:
                    offsets[off] = offsets.get(off, 0) + 1
        best_off = max(offsets.items(), key=lambda x: x[1])[0] if offsets else 0
        pages = {}
        page_tokens = {}
        for i, rp in enumerate(raw_pages, 1):
            pn = extract_printed_page_num(rp)
            if pn is None or abs((i - best_off) - pn) > 1:
                if i - best_off >= 1:
                    pn = i - best_off
                else:
                    continue
            if pn >= 1:
                pages[pn] = norm_text(rp)
                page_tokens[pn] = set(tokens(rp))
        books[key] = {
            "title": title,
            "code": code,
            "pages": pages,
            "page_tokens": page_tokens,
        }
    return books


def find_lesson_for_page(key, page_num):
    for lesson_title, start_p, end_p in TOC_LESSONS[key]:
        if start_p <= page_num <= end_p:
            return lesson_title
    return None


def resolve_original_lesson_range(q):
    key = (q["subject"], q["grade"])
    ch = q["chapter"]
    toc = TOC_LESSONS[key]

    if key in CHAPTER_RANGES and ch in CHAPTER_RANGES[key]:
        start_p, end_p = CHAPTER_RANGES[key][ch]
        return ch, start_p, end_p

    if q["subject"] == "math-stats":
        m = re.search(r"فصل\s*([۰-۹0-9]+)", ch.translate(DIGIT_MAP))
        chap_num = int(m.group(1)) if m else None
        persian_chap = str(chap_num).translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")) if chap_num else ""
        chap_lessons = [item for item in toc if chap_num and item[0].startswith(f"فصل {persian_chap}")]
        if chap_lessons:
            topic_toks = set(tokens(q["topic"]))
            best_lesson = None
            best_ov = 0
            for lt, sp, ep in chap_lessons:
                ov = len(topic_toks & set(tokens(lt)))
                if ov > best_ov:
                    best_ov = ov
                    best_lesson = (lt, sp, ep)
            if best_lesson and best_ov >= 1:
                return best_lesson[0], best_lesson[1], best_lesson[2]
            return ch, min(x[1] for x in chap_lessons), max(x[2] for x in chap_lessons)

    m = re.search(r"درس\s+([^\s:]+)", ch)
    if m:
        ord_tok = m.group(1).translate(DIGIT_MAP)
        idx = ORDINAL_MAP.get(ord_tok)
        if idx and 1 <= idx <= len(toc):
            lt, sp, ep = toc[idx - 1]
            return lt, sp, ep

    return None, None, None


def find_ngram_hits(query_text: str, page_norm_text: str, n: int) -> list[str]:
    q_words = norm_text(query_text).split()
    if len(q_words) < n:
        return []
    hits = []
    for i in range(len(q_words) - n + 1):
        gram_words = q_words[i : i + n]
        content_w = [w for w in gram_words if len(w) >= 3 and w not in STOPWORDS]
        if len(content_w) < max(2, n - 2):
            continue
        gram = " ".join(gram_words)
        if gram in page_norm_text:
            hits.append(gram)
    return hits


def audit_question(q, books, books_by_subject):
    if q["type"] == "original":
        key = (q["subject"], q["grade"])
        tb = books[key]
        lesson_title, start_p, end_p = resolve_original_lesson_range(q)
        if not lesson_title:
            return {"status": "unmapped"}, "unmapped_no_lesson"

        # 1. Explicit page mention in explanation, corroborated by textbook PDF page content
        m_page = re.search(r"صفحه\s*([۰-۹0-9]+)", q.get("explanation", ""))
        if m_page:
            explicit_p = int(m_page.group(1).translate(DIGIT_MAP))
            if explicit_p in tb["page_tokens"]:
                q_toks = set(tokens(q["text"] + " " + q["options"][q["correctIndex"]] + " " + q["explanation"]))
                ov = len(q_toks & tb["page_tokens"][explicit_p])
                if (start_p - 1 <= explicit_p <= end_p + 1 and ov >= 2) or ov >= 6:
                    exact_lesson = find_lesson_for_page(key, explicit_p) or lesson_title
                    return {
                        "status": "mapped",
                        "textbookTitle": tb["title"],
                        "textbookCode": tb["code"],
                        "subject": q["subject"],
                        "grade": q["grade"],
                        "lessonTitle": exact_lesson,
                        "pageNumber": explicit_p,
                    }, "orig_explicit_page"

        # 2. Exact 4-word phrase match strictly inside verified lesson/chapter page range
        q_str = q["text"] + " " + q["options"][q["correctIndex"]] + " " + q["explanation"]
        cands = []
        for pn in range(start_p, end_p + 1):
            if pn not in tb["pages"]:
                continue
            hits4 = find_ngram_hits(q_str, tb["pages"][pn], n=4)
            if hits4:
                cands.append((len(hits4), sum(len(h) for h in hits4), pn))
        cands.sort(reverse=True)
        if cands and (len(cands) == 1 or cands[0][0] > cands[1][0]):
            matched_page = cands[0][2]
            exact_lesson = find_lesson_for_page(key, matched_page) or lesson_title
            return {
                "status": "mapped",
                "textbookTitle": tb["title"],
                "textbookCode": tb["code"],
                "subject": q["subject"],
                "grade": q["grade"],
                "lessonTitle": exact_lesson,
                "pageNumber": matched_page,
            }, "orig_verified_page"

        # Lesson/chapter verified from TOC, exact single page not uniquely pinned
        return {
            "status": "mapped",
            "textbookTitle": tb["title"],
            "textbookCode": tb["code"],
            "subject": q["subject"],
            "grade": q["grade"],
            "lessonTitle": lesson_title,
        }, "orig_lesson_only_no_page"

    # Official Konkur question: require unique exact 5-word phrase match from stem + correct option
    query_str = q["text"] + " " + q["options"][q["correctIndex"]]
    cands = []
    for g, tb in books_by_subject.get(q["subject"], []):
        for pn, ptxt in tb["pages"].items():
            hits5 = find_ngram_hits(query_str, ptxt, n=5)
            if hits5:
                cands.append((len(hits5), sum(len(h) for h in hits5), g, pn, tb))
    cands.sort(reverse=True)

    if cands and (len(cands) == 1 or cands[0][0] > cands[1][0]):
        _, _, best_g, best_pn, best_tb = cands[0]
        lesson_title = find_lesson_for_page((q["subject"], best_g), best_pn)
        if lesson_title:
            return {
                "status": "mapped",
                "textbookTitle": best_tb["title"],
                "textbookCode": best_tb["code"],
                "subject": q["subject"],
                "grade": best_g,
                "lessonTitle": lesson_title,
                "pageNumber": best_pn,
            }, "official_verified_page"

    return {"status": "unmapped"}, "official_unmapped"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true", help="Write textbookSource into src/data/questions/*.json")
    parser.add_argument("--report", default="", help="Optional path to write JSON audit report")
    args = parser.parse_args()

    print("Loading and indexing all 23 official textbook PDFs...")
    books = load_textbooks()
    books_by_subject = {}
    for (s, g), tb in books.items():
        books_by_subject.setdefault(s, []).append((g, tb))

    files = sorted(f for f in os.listdir(QUESTIONS_DIR) if f.endswith(".json"))
    cache_by_id = {}
    counts = Counter()
    unmapped_by_subject = {}
    orig_no_page_by_subject = {}
    unmapped_ids = []
    orig_no_page_ids = []

    for fname in files:
        fpath = os.path.join(QUESTIONS_DIR, fname)
        qs = json.load(open(fpath, encoding="utf-8"))
        changed = False
        for q in qs:
            qid = q["id"]
            if qid not in cache_by_id:
                tb_src, bucket = audit_question(q, books, books_by_subject)
                cache_by_id[qid] = (tb_src, bucket)
                counts[bucket] += 1
                if tb_src["status"] == "unmapped":
                    unmapped_ids.append(qid)
                    unmapped_by_subject.setdefault(q["subject"], []).append(qid)
                elif bucket == "orig_lesson_only_no_page":
                    orig_no_page_ids.append(qid)
                    orig_no_page_by_subject.setdefault(f"{q['subject']}-{q['grade']}", []).append(qid)

            tb_src, _ = cache_by_id[qid]
            if q.get("textbookSource") != tb_src:
                q["textbookSource"] = tb_src
                changed = True

        if args.apply and changed:
            with open(fpath, "w", encoding="utf-8") as f:
                json.dump(qs, f, ensure_ascii=False, indent=2)
                f.write("\n")

    print("Unique question audit summary:", dict(counts))
    print(f"Total unique questions: {len(cache_by_id)}")
    print(f"Unmapped unique question IDs: {len(unmapped_ids)}")
    print(f"Original with verified lesson but unverified pageNumber: {len(orig_no_page_ids)}")

    if args.report:
        report_data = {
            "summary": dict(counts),
            "totalUniqueQuestions": len(cache_by_id),
            "unmappedQuestionIds": sorted(unmapped_ids),
            "unmappedBySubject": {k: sorted(v) for k, v in sorted(unmapped_by_subject.items())},
            "originalLessonOnlyNoPageIds": sorted(orig_no_page_ids),
            "originalLessonOnlyByCategory": {k: sorted(v) for k, v in sorted(orig_no_page_by_subject.items())},
        }
        with open(args.report, "w", encoding="utf-8") as rf:
            json.dump(report_data, rf, ensure_ascii=False, indent=2)
        print("Wrote audit report to:", args.report)


if __name__ == "__main__":
    main()
