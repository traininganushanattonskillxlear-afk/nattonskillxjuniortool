import {
  GRADE_BY_TYPE,
  type AssignmentDocument,
  type LessonRecord,
} from '../types/lesson';

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'assignment'
  );
}

/**
 * Ensures older saved lessons without a dedicated `assignmentDocument`
 * still produce a structured, separate Question Paper & Answer Key
 * derived from subtopics/objectives/tasks rather than repeating video quiz items.
 */
export function resolveAssignmentDocument(lesson: LessonRecord): AssignmentDocument {
  if (
    lesson.assignmentDocument &&
    lesson.assignmentDocument.chapterHeading &&
    (lesson.assignmentDocument.mcqs?.length > 0 ||
      lesson.assignmentDocument.fillInTheBlanks?.length > 0 ||
      lesson.assignmentDocument.shortAnswers?.length > 0)
  ) {
    return lesson.assignmentDocument;
  }

  const gradeLabel = GRADE_BY_TYPE[lesson.grade_type]?.label || 'Class 4–9';
  const topic = lesson.mainTopic || lesson.title;
  const sub = lesson.subtopics?.length > 0 ? lesson.subtopics : [topic];
  const levelKeyTerms = lesson.levels.flatMap((lv) => lv.vocabulary || []).slice(0, 6);
  const objs = lesson.learningObjectives || [];

  const mcqs = sub.slice(0, 4).map((st, i) => ({
    id: `fallback_mcq_${i + 1}`,
    gradeBand: gradeLabel,
    question: `Which statement best connects to "${st}" in the chapter ${topic}?`,
    options: [
      `It explains a key building block of ${topic}`,
      'It is unrelated to the chapter concepts',
      'It only applies outside school learning',
      'It contradicts all classroom examples',
    ],
    correctAnswer: `It explains a key building block of ${topic}`,
    explanation: `${st} directly builds understanding of ${topic}.`,
  }));

  const fillInTheBlanks = (levelKeyTerms.length >= 3 ? levelKeyTerms : sub).slice(0, 4).map((term, i) => ({
    id: `fallback_fib_${i + 1}`,
    gradeBand: gradeLabel,
    prompt: `In the chapter "${topic}", an important concept or key term to remember is ________ (hint: starts with "${term.slice(0, 2)}").`,
    answer: term,
    hint: term.slice(0, 2) + '...',
  }));

  const shortAnswers = (
    lesson.assignment?.tasks?.length > 0
      ? lesson.assignment.tasks.map((t, i) => ({
          id: `fallback_sa_${i + 1}`,
          gradeBand: t.gradeBand || gradeLabel,
          question: `${t.title}: ${t.instructions}`,
          modelAnswer: `Student explains ${t.title} clearly using examples from ${topic} and key vocabulary (${levelKeyTerms.slice(0, 3).join(', ') || topic}).`,
          marks: 4,
        }))
      : objs.slice(0, 3).map((obj, i) => ({
          id: `fallback_sa_${i + 1}`,
          gradeBand: gradeLabel,
          question: `In your own words, demonstrate this goal: ${obj}`,
          modelAnswer: `A complete response covers ${obj} accurately with at least one everyday example from ${topic}.`,
          marks: 4,
        }))
  );

  const totalMarks = mcqs.length + fillInTheBlanks.length + shortAnswers.reduce((s, q) => s + q.marks, 0);

  return {
    chapterHeading: `Chapter: ${lesson.title}`,
    subtitle: `${lesson.subject} · ${gradeLabel} · Independent Practice Assignment (Separate from Video Quiz)`,
    totalMarks,
    estimatedMinutes: Math.max(20, (lesson.assignment?.tasks?.length || 2) * 15),
    instructions: [
      'Read the chapter heading and all sections carefully before answering.',
      'These assignment questions are separate from the questions shown inside the lesson video.',
      'Attempt all Multiple Choice, Fill in the Blanks, and Short Answer questions neatly.',
    ],
    mcqs,
    fillInTheBlanks,
    shortAnswers,
    excludesVideoQuestions: true,
  };
}

function buildBaseStyles(): string {
  return `
    body {
      font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
      color: #0F1D36;
      background: #FFFFFF;
      margin: 0;
      padding: 36px 44px;
      line-height: 1.55;
    }
    .doc-wrap { max-width: 820px; margin: 0 auto; }
    .brand-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 3px solid #0F1D36;
      padding-bottom: 12px;
      margin-bottom: 20px;
    }
    .brand { font-weight: 800; font-size: 16px; letter-spacing: -0.02em; color: #0F1D36; }
    .doc-tag {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      padding: 4px 10px;
      border: 1.5px solid #0B8A94;
      color: #076D75;
      border-radius: 6px;
    }
    .doc-tag.key { border-color: #1B5E44; color: #1B5E44; background: #ECFDF5; }
    h1 { font-size: 24px; margin: 0 0 6px; color: #0F1D36; }
    .subtitle { font-size: 13px; color: #526075; margin: 0 0 18px; }
    .student-grid {
      display: grid;
      grid-template-columns: 1.6fr 1fr 1fr;
      gap: 12px;
      padding: 12px 14px;
      border: 1px solid #CBD5E1;
      border-radius: 8px;
      margin-bottom: 20px;
      font-size: 12.5px;
    }
    .meta-strip {
      display: flex;
      justify-content: space-between;
      font-size: 12.5px;
      color: #334155;
      background: #F8FAFC;
      padding: 8px 12px;
      border-radius: 6px;
      margin-bottom: 18px;
      font-weight: 600;
    }
    .instructions {
      font-size: 12.5px;
      color: #334155;
      margin: 0 0 22px;
      padding-left: 18px;
    }
    h2 {
      font-size: 15px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      border-bottom: 1.5px solid #E2E6EC;
      padding-bottom: 6px;
      margin: 26px 0 14px;
      color: #0F1D36;
    }
    .q-item { margin-bottom: 16px; page-break-inside: avoid; }
    .q-title { font-size: 13.5px; font-weight: 600; margin: 0 0 6px; }
    .q-meta { font-size: 11px; font-weight: 500; color: #526075; margin-left: 6px; }
    .options { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 18px; padding-left: 18px; font-size: 13px; }
    .write-lines { margin-top: 8px; }
    .write-line { border-bottom: 1px solid #94A3B8; height: 22px; width: 100%; }
    .ans-box {
      background: #F0FDF4;
      border: 1px solid #BBF7D0;
      border-radius: 6px;
      padding: 8px 12px;
      font-size: 13px;
      color: #14532D;
      margin-top: 6px;
    }
    .ans-label { font-weight: 700; }
    .explain { font-size: 12px; color: #334155; margin-top: 4px; }
    .word-bank {
      background: #F8FAFC;
      border: 1px dashed #94A3B8;
      border-radius: 6px;
      padding: 10px 14px;
      font-size: 12.5px;
      margin-bottom: 14px;
    }
    @media print {
      body { padding: 18px 24px; }
      .no-print { display: none !important; }
    }
  `;
}

export function buildQuestionPaperHtml(lesson: LessonRecord): string {
  const doc = resolveAssignmentDocument(lesson);
  const gradeLabel = GRADE_BY_TYPE[lesson.grade_type]?.label || 'Class 4–9';

  const mcqHtml = doc.mcqs
    .map(
      (q, i) => `
      <div class="q-item">
        <div class="q-title">${i + 1}. ${escapeHtml(q.question)} <span class="q-meta">[${escapeHtml(q.gradeBand)} · 1 mark]</span></div>
        <div class="options">
          ${q.options
            .map((opt, oi) => `<div>${String.fromCharCode(65 + oi)}) ${escapeHtml(opt)}</div>`)
            .join('')}
        </div>
      </div>`,
    )
    .join('');

  const fibHtml = doc.fillInTheBlanks
    .map(
      (q, i) => `
      <div class="q-item">
        <div class="q-title">${i + 1}. ${escapeHtml(q.prompt)} <span class="q-meta">[${escapeHtml(q.gradeBand)} · 1 mark]</span></div>
      </div>`,
    )
    .join('');

  const shortHtml = doc.shortAnswers
    .map(
      (q, i) => `
      <div class="q-item">
        <div class="q-title">${i + 1}. ${escapeHtml(q.question)} <span class="q-meta">[${escapeHtml(q.gradeBand)} · ${q.marks} marks]</span></div>
        <div class="write-lines">
          <div class="write-line"></div>
          <div class="write-line"></div>
          <div class="write-line"></div>
        </div>
      </div>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(doc.chapterHeading)} — Question Paper</title>
  <style>${buildBaseStyles()}</style>
</head>
<body>
  <div class="doc-wrap">
    <div class="brand-bar">
      <div class="brand">NATTON SkillX Junior</div>
      <div class="doc-tag">Assignment Question Paper</div>
    </div>
    <h1>${escapeHtml(doc.chapterHeading)}</h1>
    <p class="subtitle">${escapeHtml(lesson.subject)} · ${escapeHtml(gradeLabel)} · Standalone Practice Assignment (Separate from Lesson Video Questions)</p>
    <div class="student-grid">
      <div><strong>Student Name:</strong> _____________________</div>
      <div><strong>Class / Sec:</strong> ____________</div>
      <div><strong>Date:</strong> ____________</div>
    </div>
    <div class="meta-strip">
      <span>Total Marks: ${doc.totalMarks}</span>
      <span>Suggested Time: ${doc.estimatedMinutes} mins</span>
      <span>Sections: MCQ · Fill in the Blanks · Q&amp;A</span>
    </div>
    <ul class="instructions">
      ${doc.instructions.map((ins) => `<li>${escapeHtml(ins)}</li>`).join('')}
    </ul>

    <h2>Section A — Multiple Choice Questions (${doc.mcqs.length} × 1 = ${doc.mcqs.length} Marks)</h2>
    ${mcqHtml || '<p>No MCQ items in this sheet.</p>'}

    <h2>Section B — Fill in the Blanks (${doc.fillInTheBlanks.length} × 1 = ${doc.fillInTheBlanks.length} Marks)</h2>
    ${fibHtml || '<p>No fill-in-the-blank items in this sheet.</p>'}

    <h2>Section C — Short &amp; Analytical Answer Questions</h2>
    ${shortHtml || '<p>No short answer items in this sheet.</p>'}
  </div>
</body>
</html>`;
}

export function buildAnswerKeyHtml(lesson: LessonRecord): string {
  const doc = resolveAssignmentDocument(lesson);
  const gradeLabel = GRADE_BY_TYPE[lesson.grade_type]?.label || 'Class 4–9';

  const mcqKeyHtml = doc.mcqs
    .map(
      (q, i) => `
      <div class="q-item">
        <div class="q-title">${i + 1}. ${escapeHtml(q.question)} <span class="q-meta">[${escapeHtml(q.gradeBand)} · 1 mark]</span></div>
        <div class="ans-box"><span class="ans-label">Answer:</span> ${escapeHtml(q.correctAnswer)}</div>
        ${q.explanation ? `<div class="explain"><strong>Explanation:</strong> ${escapeHtml(q.explanation)}</div>` : ''}
      </div>`,
    )
    .join('');

  const fibKeyHtml = doc.fillInTheBlanks
    .map(
      (q, i) => `
      <div class="q-item">
        <div class="q-title">${i + 1}. ${escapeHtml(q.prompt)} <span class="q-meta">[${escapeHtml(q.gradeBand)} · 1 mark]</span></div>
        <div class="ans-box"><span class="ans-label">Answer:</span> ${escapeHtml(q.answer)}</div>
      </div>`,
    )
    .join('');

  const shortKeyHtml = doc.shortAnswers
    .map(
      (q, i) => `
      <div class="q-item">
        <div class="q-title">${i + 1}. ${escapeHtml(q.question)} <span class="q-meta">[${escapeHtml(q.gradeBand)} · ${q.marks} marks]</span></div>
        <div class="ans-box"><span class="ans-label">Model Answer:</span> ${escapeHtml(q.modelAnswer)}</div>
      </div>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(doc.chapterHeading)} — Answer Key</title>
  <style>${buildBaseStyles()}</style>
</head>
<body>
  <div class="doc-wrap">
    <div class="brand-bar">
      <div class="brand">NATTON SkillX Junior · Admin / Teacher Copy</div>
      <div class="doc-tag key">Assignment Answer Key</div>
    </div>
    <h1>${escapeHtml(doc.chapterHeading)} — Answer Key</h1>
    <p class="subtitle">${escapeHtml(lesson.subject)} · ${escapeHtml(gradeLabel)} · Separate Solutions Document (Excludes In-Video Quiz Items)</p>
    <div class="meta-strip">
      <span>Total Marks: ${doc.totalMarks}</span>
      <span>Confidential Teacher Evaluation Key</span>
      <span>Sections A, B &amp; C</span>
    </div>

    <h2>Section A — MCQ Answers</h2>
    ${mcqKeyHtml}

    <h2>Section B — Fill in the Blanks Answers</h2>
    ${fibKeyHtml}

    <h2>Section C — Model Answers &amp; Marking Guide</h2>
    ${shortKeyHtml}
  </div>
</body>
</html>`;
}

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadAssignmentDoc(
  lesson: LessonRecord,
  kind: 'questions' | 'answers',
  format: 'doc' | 'html' = 'doc',
) {
  const html = kind === 'questions' ? buildQuestionPaperHtml(lesson) : buildAnswerKeyHtml(lesson);
  const base = slugify(resolveAssignmentDocument(lesson).chapterHeading);
  const suffix = kind === 'questions' ? 'question-paper' : 'answer-key';
  if (format === 'doc') {
    // Word-compatible HTML document opens natively in Microsoft Word & Google Docs
    const wordHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">${html.replace(/^<!doctype html>\s*<html[^>]*>/i, '')}`;
    triggerDownload(wordHtml, `${base}-${suffix}.doc`, 'application/msword;charset=utf-8');
  } else {
    triggerDownload(html, `${base}-${suffix}.html`, 'text/html;charset=utf-8');
  }
}

/**
 * Prints cleanly via a hidden same-origin iframe (never window.open).
 */
export function printAssignmentDoc(
  lesson: LessonRecord,
  kind: 'questions' | 'answers',
) {
  const html = kind === 'questions' ? buildQuestionPaperHtml(lesson) : buildAnswerKeyHtml(lesson);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => iframe.remove(), 1200);
    }
  }, 250);
}
