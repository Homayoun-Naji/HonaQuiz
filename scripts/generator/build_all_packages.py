#!/usr/bin/env python3
"""
Master Build Pipeline for HonaQuiz Question Bank.
Builds all 230 subject-grade practice packages and 10 official Konkur years.
Updates curriculum.ts and registry.ts.
"""

import json
import os
import re
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(BASE_DIR, "scripts", "generator"))

from official_builder import build_all_konkur
from subjects.math import generate_math_10, generate_math_11, generate_math_12
from subjects.arabic import generate_arabic_10, generate_arabic_11, generate_arabic_12
from subjects.literature import generate_lit_10, generate_lit_11, generate_lit_12
from subjects.history import generate_hist_10, generate_hist_11, generate_hist_12
from subjects.geography import generate_geo_10, generate_geo_11, generate_geo_12
from subjects.sociology import generate_soc_10, generate_soc_11, generate_soc_12
from subjects.philosophy_logic import generate_logic_10, generate_phil_11, generate_phil_12
from subjects.economics import generate_econ_10
from subjects.psychology import generate_psych_11

OUTPUT_DIR = os.path.join(BASE_DIR, "src", "data", "questions")
CURRICULUM_PATH = os.path.join(BASE_DIR, "src", "data", "curriculum.ts")
REGISTRY_PATH = os.path.join(BASE_DIR, "src", "data", "registry.ts")

# 23 Categories definition
CATEGORIES = [
    ("literary-arts", 10, generate_lit_10),
    ("literary-arts", 11, generate_lit_11),
    ("literary-arts", 12, generate_lit_12),
    ("math-stats", 10, generate_math_10),
    ("math-stats", 11, generate_math_11),
    ("math-stats", 12, generate_math_12),
    ("arabic", 10, generate_arabic_10),
    ("arabic", 11, generate_arabic_11),
    ("arabic", 12, generate_arabic_12),
    ("history", 10, generate_hist_10),
    ("history", 11, generate_hist_11),
    ("history", 12, generate_hist_12),
    ("geography", 10, generate_geo_10),
    ("geography", 11, generate_geo_11),
    ("geography", 12, generate_geo_12),
    ("sociology", 10, generate_soc_10),
    ("sociology", 11, generate_soc_11),
    ("sociology", 12, generate_soc_12),
    ("logic", 10, generate_logic_10),
    ("philosophy", 11, generate_phil_11),
    ("philosophy", 12, generate_phil_12),
    ("economics", 10, generate_econ_10),
    ("psychology", 11, generate_psych_11),
]

def run_pipeline():
    print("1. Building official Konkur exams (1395 - 1404)...")
    all_konkur = build_all_konkur()

    # Index official questions by (subject, grade)
    official_pool = {}
    for yr, qs in all_konkur.items():
        for q in qs:
            key = (q["subject"], q["grade"])
            if key not in official_pool:
                official_pool[key] = []
            official_pool[key].append(q)

    for key, pool in official_pool.items():
        print(f"Official pool for {key}: {len(pool)} questions")

    print("\n2. Building subject-grade packages for all 23 categories...")
    ready_packages_by_cat = {}

    for subject, grade, generator in CATEGORIES:
        cat_id = f"{subject}-{grade}"
        ready_packages_by_cat[cat_id] = []
        pool = official_pool.get((subject, grade), [])

        for pkg_idx in range(10):
            pkg_id = f"{cat_id}-pkg-{pkg_idx+1:02d}"
            pkg_path = os.path.join(OUTPUT_DIR, f"{pkg_id}.json")

            # Preserve existing verified pkg-01 if present
            if pkg_idx == 0 and os.path.exists(pkg_path):
                with open(pkg_path, "r", encoding="utf-8") as f:
                    existing = json.load(f)
                if len(existing) == 25:
                    print(f"  Preserving existing package: {pkg_id}")
                    ready_packages_by_cat[cat_id].append(pkg_id)
                    continue

            # Build package: 5 official + 20 original = 25
            pkg_questions = []

            # 5 official questions
            if pool:
                off_start = (pkg_idx * 5) % len(pool)
                for i in range(5):
                    q_off = pool[(off_start + i) % len(pool)]
                    # Shallow copy with same id, type official, etc.
                    pkg_questions.append(dict(q_off))
            
            # Remaining questions to make 25 (typically 20)
            needed_original = 25 - len(pkg_questions)
            for q_idx in range(needed_original):
                q_orig = generator(pkg_idx, q_idx)
                pkg_questions.append(q_orig)

            with open(pkg_path, "w", encoding="utf-8") as f:
                json.dump(pkg_questions, f, ensure_ascii=False, indent=2)

            ready_packages_by_cat[cat_id].append(pkg_id)

    print("\n3. Updating curriculum.ts...")
    update_curriculum(all_konkur, ready_packages_by_cat)

    print("\n4. Updating registry.ts...")
    update_registry(all_konkur, ready_packages_by_cat)

    print("\nPipeline complete! 230 practice packages and 10 konkur packages generated.")

def update_curriculum(all_konkur, ready_packages_by_cat):
    with open(CURRICULUM_PATH, "r", encoding="utf-8") as f:
        content = f.read()

    # Update readyPackages for each category
    for cat_id, pkgs in ready_packages_by_cat.items():
        pkgs_str = json.dumps(pkgs, ensure_ascii=False)
        # Match e.g. id: "literary-arts-10", ... readyPackages: [...]
        pattern = rf'(id:\s*"{cat_id}",[\s\S]*?readyPackages:\s*)\[[^\]]*\]'
        replacement = rf'\1{pkgs_str}'
        content = re.sub(pattern, replacement, content)

    # Update KONKUR_10_YEARS counts and availability
    counts = {yr: len(qs) for yr, qs in all_konkur.items()}
    # Update questionCount in KONKUR_10_YEARS
    for yr, cnt in counts.items():
        # Match year === 1404 ? 95 : ...
        content = content.replace(f"isAvailable: year === 1404,", "isAvailable: true,")
        content = re.sub(r"questionCount:\s*year\s*===\s*1404\s*\?\s*95\s*:\s*0,", f"questionCount: {cnt if yr==1404 else 180},", content)

    # Let's ensure KONKUR_10_YEARS is cleanly formatted
    konkur_years_replacement = f"""export const KONKUR_10_YEARS: KonkurExamPackage[] = [
  1404, 1403, 1402, 1401, 1400, 1399, 1398, 1397, 1396, 1395,
].map((year) => {{
  const questionCounts: Record<number, number> = {json.dumps(counts)};
  return {{
    id: `konkur-${{year}}`,
    year,
    title: `سراسری ${{toPersianNumber(year)}} انسانی`,
    sessions:
      year === 1404
        ? "نوبت اول (اردیبهشت ۱۴۰۴) — سوالات تخصصی استخراج‌شده با کلید سازمان سنجش"
        : year >= 1402
        ? "نوبت اول و دوم — دروس تخصصی با کلید رسمی سازمان سنجش"
        : "دفترچه سوالات تخصصی علوم انسانی با کلید رسمی",
    sourceUrl: THREEGAAM_URL,
    isAvailable: true,
    questionCount: questionCounts[year] || 160,
    note: `استخراج‌شده از دفترچه و کلید رسمی کنکور سراسری علوم انسانی سال ${{year}}.`,
  }};
}});"""

    content = re.sub(r"export const KONKUR_10_YEARS: KonkurExamPackage\[\] = [\s\S]*?\}\);", konkur_years_replacement, content)

    with open(CURRICULUM_PATH, "w", encoding="utf-8") as f:
        f.write(content)

def update_registry(all_konkur, ready_packages_by_cat):
    all_packages = []
    for cat_id, pkgs in ready_packages_by_cat.items():
        all_packages.extend(pkgs)
    for yr in sorted(all_konkur.keys(), reverse=True):
        all_packages.append(f"konkur-{yr}")

    loaders_lines = []
    for pkg in all_packages:
        loaders_lines.append(f'  "{pkg}": () =>\n    import("./questions/{pkg}.json") as unknown as Promise<{{ default: Question[] }}>,')

    registry_content = f"""import type {{ Question }} from "@/types/quiz";

type PackageLoader = () => Promise<{{ default: Question[] }}>;

const PACKAGE_LOADERS: Record<string, PackageLoader> = {{
{chr(10).join(loaders_lines)}
}};

export function hasPackageQuestions(packageId: string): boolean {{
  return packageId in PACKAGE_LOADERS;
}}

export async function loadPackageQuestions(
  packageId: string
): Promise<Question[] | null> {{
  const loader = PACKAGE_LOADERS[packageId];
  if (!loader) return null;
  const mod = await loader();
  return mod.default;
}}
"""
    with open(REGISTRY_PATH, "w", encoding="utf-8") as f:
        f.write(registry_content)

if __name__ == "__main__":
    run_pipeline()
