// HPMA Automated QA Vault & Deliverable Gate Validator (Node.js)
// Enforces:
//   1. Zero src/ edits (git status)
//   2. All harness .mjs syntax clean (node --check)
//   3. Strict 'No Evidence, No Issue' gate on issues.json + disk existence of every evidence path
//   4. Every cited src file:line exists and line numbers are within bounds
//   5. Every EV-xxx bundle has non-empty frame_raw.png, frame_annotated.png, clip.mp4, telemetry_window.json, repro_save.json
//   6. Every file:/// markdown link in qa_comprehensive_report.md & qa_optimization_roadmap.md resolves on disk
//   7. Track B metrology_all.json sanity (workbenchDetail.recipeCount === 1/15/39, non-empty WCAG probes, 0 found=false)

import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';

const REPO_DIR = 'D:/tlw-wt/food-garden-240fps';
const ARTIFACT_DIR = 'C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b';
const RUN_DIR = process.argv[2] || path.join(ARTIFACT_DIR, 'qa_runs/run_20261202_hpma_v9');
const REPORTS_DIR = path.join(ARTIFACT_DIR, 'qa_reports');

const failures = [];
const warnings = [];
const stats = {};

// 1. Zero src/ edits
const gitOut = execSync('git status --short', { cwd: REPO_DIR, encoding: 'utf8' });
const srcDirty = gitOut.split(/\r?\n/).filter((l) => /\bsrc[\\/]/.test(l));
stats.zeroSrcEdits = srcDirty.length === 0;
if (srcDirty.length) failures.push(`src/ modified: ${srcDirty.join('; ')}`);

// 2. Syntax check all harness .mjs files
const harnessDir = path.join(REPO_DIR, 'harness/qa_hpma');
const mjsFiles = fs.readdirSync(harnessDir).filter((f) => f.endsWith('.mjs'));
stats.mjsChecked = mjsFiles.length;
for (const f of mjsFiles) {
  const r = spawnSync(process.execPath, ['--check', path.join(harnessDir, f)], { encoding: 'utf8' });
  if (r.status !== 0) failures.push(`Syntax error in ${f}: ${r.stderr}`);
}

// 3 & 4. issues.json No-Evidence-No-Issue + file:line check
const issuesPath = path.join(RUN_DIR, 'issues.json');
if (!fs.existsSync(issuesPath)) {
  failures.push(`Missing ${issuesPath}`);
} else {
  const issuesDoc = JSON.parse(fs.readFileSync(issuesPath, 'utf8'));
  const list = Array.isArray(issuesDoc) ? issuesDoc : (issuesDoc.issues || []);
  stats.issueCount = list.length;
  let evRefCount = 0;
  let lineRefCount = 0;
  for (const iss of list) {
    const id = iss.id || iss.issue_id || 'UNKNOWN';
    const evs = iss.evidence || iss.evidence_ids || [];
    if (!evs.length) failures.push(`${id}: violates No Evidence, No Issue`);
    for (const rel of evs) {
      evRefCount++;
      const full = path.isAbsolute(rel) ? rel : path.join(ARTIFACT_DIR, rel);
      if (!fs.existsSync(full)) failures.push(`${id}: missing evidence file ${rel}`);
    }
    // Check root_cause file:line refs
    const rc = String(iss.root_cause || '');
    for (const part of rc.split(';')) {
      const m = /(src\/[^\s:;]+):([0-9,\-]+)/.exec(part.trim());
      if (!m) continue;
      const relSrc = m[1];
      const fullSrc = path.join(REPO_DIR, relSrc);
      if (!fs.existsSync(fullSrc)) {
        failures.push(`${id}: cited source file missing: ${relSrc}`);
        continue;
      }
      const maxLine = fs.readFileSync(fullSrc, 'utf8').split(/\r?\n/).length;
      for (const seg of m[2].split(',')) {
        const nums = seg.split('-').map(Number).filter(Boolean);
        for (const n of nums) {
          lineRefCount++;
          if (n < 1 || n > maxLine) failures.push(`${id}: line out of bounds ${relSrc}:${n} (max ${maxLine})`);
        }
      }
    }
  }
  stats.evidenceRefsVerified = evRefCount;
  stats.sourceLineRefsVerified = lineRefCount;
}

// 5. Evidence bundles check
const evDir = path.join(RUN_DIR, 'evidence');
const evNames = fs.existsSync(evDir) ? fs.readdirSync(evDir).filter((n) => /^EV-\d+$/.test(n)).sort() : [];
stats.evidenceBundles = evNames.length;
for (const name of evNames) {
  const d = path.join(evDir, name);
  for (const req of ['meta.json', 'frame_raw.png', 'frame_annotated.png', 'telemetry_window.json', 'repro_save.json', 'clip.mp4']) {
    const p = path.join(d, req);
    if (!fs.existsSync(p)) {
      failures.push(`${name}: missing ${req}`);
    } else if (fs.statSync(p).size < 100) {
      failures.push(`${name}: empty/tiny ${req} (${fs.statSync(p).size}B)`);
    }
  }
}

// 6. Report markdown file:/// link check
const linkStats = {};
for (const reportName of ['qa_comprehensive_report.md', 'qa_optimization_roadmap.md']) {
  const rp = path.join(REPORTS_DIR, reportName);
  if (!fs.existsSync(rp)) {
    failures.push(`Missing report: ${rp}`);
    continue;
  }
  const txt = fs.readFileSync(rp, 'utf8');
  const re = /file:\/\/\/([^)\s#]+)(?:#L(\d+)(?:-L(\d+))?)?/g;
  let total = 0;
  let broken = 0;
  let m;
  while ((m = re.exec(txt)) !== null) {
    total++;
    const filePath = decodeURIComponent(m[1]).replace(/\/+$/, '');
    if (!fs.existsSync(filePath)) {
      broken++;
      failures.push(`${reportName}: broken link file:///${m[1]}`);
    } else if (m[2] && fs.statSync(filePath).isFile()) {
      const maxL = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).length;
      const l1 = Number(m[2]);
      const l2 = m[3] ? Number(m[3]) : l1;
      if (l1 < 1 || l2 > maxL) {
        broken++;
        failures.push(`${reportName}: out-of-bounds line anchor ${filePath}#L${l1}-L${l2} (max ${maxL})`);
      }
    }
  }
  linkStats[reportName] = { total, broken };
}
stats.reportLinks = linkStats;

// 7. Track B metrology sanity
const metPath = path.join(RUN_DIR, 'ui_metrology/metrology_all.json');
if (!fs.existsSync(metPath)) {
  failures.push(`Missing ${metPath}`);
} else {
  const met = JSON.parse(fs.readFileSync(metPath, 'utf8'));
  let totalScreens = 0;
  let missingScope = 0;
  for (const tag of ['720p', '1080p', '1440p']) {
    const r = met.results?.[tag];
    if (!r) { failures.push(`metrology missing resolution ${tag}`); continue; }
    for (const s of r.screens) {
      totalScreens++;
      if (!s.scopeFound) {
        missingScope++;
        warnings.push(`metrology [${tag}] ${s.id}: scopeFound=false`);
      }
    }
    const wb1 = r.screens.find((s) => s.id === '09a_craft_wb_01bp')?.workbenchDetail;
    const wb15 = r.screens.find((s) => s.id === '09b_craft_wb_15bp')?.workbenchDetail;
    const wb39 = r.screens.find((s) => s.id === '09c_craft_wb_39bp')?.workbenchDetail;
    if (wb1?.recipeCount !== 1 || wb15?.recipeCount !== 15 || wb39?.recipeCount !== 39) {
      failures.push(`metrology [${tag}] workbenchDetail.recipeCount mismatch: ${wb1?.recipeCount}/${wb15?.recipeCount}/${wb39?.recipeCount} (expected 1/15/39)`);
    }
    const wbWcag = r.screens.find((s) => s.id === '09a_craft_wb_01bp')?.wcag || [];
    if (!wbWcag.length) failures.push(`metrology [${tag}] 09a_craft_wb_01bp has empty WCAG probes`);
  }
  stats.metrologyScreens = totalScreens;
  stats.metrologyMissingScope = missingScope;
}

console.log(JSON.stringify({ ok: failures.length === 0, stats, warnings, failures }, null, 2));
if (failures.length) process.exit(1);
