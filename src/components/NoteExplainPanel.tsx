import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import type { NoteExplainMode, NoteExplainResponse } from '../lib/schema';

interface Props {
  isOpen: boolean;
  subject: string;
  noteTitle: string;
  noteContent: string;
  initialTopic?: string;
  actionLabel?: string;
  onInsert?: (formattedText: string) => Promise<void> | void;
  onClose: () => void;
}

const MODES: Array<{ id: NoteExplainMode; label: string }> = [
  { id: 'simple', label: 'Simple' },
  { id: 'summary', label: 'Summary' },
  { id: 'exam', label: 'Exam Points' },
  { id: 'quiz', label: 'Practice Q&A' },
];

export function formatExplanationForNote(result: NoteExplainResponse): string {
  const lines: string[] = [];
  lines.push(`--- ${result.headline} ---`);
  if (result.explanation) {
    lines.push('');
    lines.push(result.explanation);
  }
  if (result.keyPoints.length > 0) {
    lines.push('');
    lines.push('Key Takeaways:');
    for (const pt of result.keyPoints) {
      lines.push(`• ${pt}`);
    }
  }
  if (result.example) {
    lines.push('');
    lines.push(`Example: ${result.example}`);
  }
  if (result.practiceQuestions.length > 0) {
    lines.push('');
    lines.push('Practice Questions:');
    for (const qa of result.practiceQuestions) {
      lines.push(`Q: ${qa.question}`);
      lines.push(`A: ${qa.answer}`);
    }
  }
  return lines.join('\n');
}

export const NoteExplainPanel: React.FC<Props> = ({
  isOpen,
  subject,
  noteTitle,
  noteContent,
  initialTopic = '',
  actionLabel = 'Insert into Note',
  onInsert,
  onClose,
}) => {
  const [mode, setMode] = useState<NoteExplainMode>('simple');
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<NoteExplainResponse | null>(null);
  const [inserted, setInserted] = useState(false);
  const [openAnswers, setOpenAnswers] = useState<Record<number, boolean>>({});

  useEffect(() => {
    if (isOpen) {
      setError('');
      setInserted(false);
      setResult(null);
      setQuestion('');
      setOpenAnswers({});
      setMode('simple');
    }
  }, [isOpen, initialTopic, noteTitle]);

  if (!isOpen) return null;

  const runExplain = async (selectedMode: NoteExplainMode, customQuestion = '') => {
    setError('');
    setInserted(false);
    setLoading(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 40000);
    try {
      const response = await fetch('/api/ai/note-explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          subject,
          noteTitle,
          noteContent,
          topic: initialTopic,
          mode: selectedMode,
          question: customQuestion,
        }),
      });
      const text = await response.text();
      let data: (NoteExplainResponse & { error?: string }) | null = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!response.ok) {
        throw new Error(data?.error || 'Could not generate explanation. Please try again.');
      }
      if (!data) {
        throw new Error('Unexpected response from tutor. Please try again.');
      }
      setResult({
        headline: data.headline || initialTopic || noteTitle || 'Explanation',
        explanation: data.explanation || '',
        keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints : [],
        example: data.example || '',
        practiceQuestions: Array.isArray(data.practiceQuestions) ? data.practiceQuestions : [],
      });
      setOpenAnswers(
        selectedMode === 'quiz' ? {} : { 0: true, 1: true, 2: true, 3: true }
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Explanation timed out. Please try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to explain right now.');
      }
    } finally {
      window.clearTimeout(timer);
      setLoading(false);
    }
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setMode('ask');
    await runExplain('ask', question.trim());
  };

  const handleInsertClick = async () => {
    if (!result || !onInsert) return;
    await onInsert(formatExplanationForNote(result));
    setInserted(true);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="note-explain-title"
        className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <h2
              id="note-explain-title"
              className="flex items-center gap-2 text-base font-semibold text-slate-900"
            >
              <Sparkles className="h-4 w-4 text-[#1E3A5F]" />
              <span>AI Study Explanation</span>
            </h2>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {subject ? `${subject} · ` : ''}
              {initialTopic || noteTitle || 'Current note'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close explanation panel"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Mode Tabs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-xl bg-slate-100 p-1">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                disabled={loading}
                onClick={() => {
                  setMode(m.id);
                  void runExplain(m.id);
                }}
                className={`min-h-[34px] rounded-lg px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  mode === m.id && result
                    ? 'bg-white text-slate-900 shadow-sm'
                    : mode === m.id
                      ? 'bg-white/80 text-[#1E3A5F]'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {!result && !loading && (
            <button
              type="button"
              onClick={() => void runExplain(mode)}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#162D4A] cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              <span>Explain with AI</span>
            </button>
          )}

          {/* Custom Follow-up Question */}
          <form onSubmit={handleAsk} className="flex items-center gap-2">
            <input
              type="text"
              maxLength={400}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask anything about this note or topic..."
              className="flex-1 min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !question.trim()}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              Ask
            </button>
          </form>

          {loading && (
            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-6 py-10 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#1E3A5F]" />
              <p className="mt-3 text-sm font-medium text-slate-700">Breaking it down clearly...</p>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}

          {result && !loading && (
            <div className="space-y-5 border-t border-slate-200 pt-5">
              <div>
                <h3 className="text-base font-semibold text-slate-900">{result.headline}</h3>
                {result.explanation && (
                  <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                    {result.explanation}
                  </p>
                )}
              </div>

              {result.keyPoints.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Key takeaways
                  </h4>
                  <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-slate-700 list-disc list-inside">
                    {result.keyPoints.map((pt, i) => (
                      <li key={i}>{pt}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.example && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <h4 className="text-xs font-semibold text-slate-700">Example / Analogy</h4>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-700 whitespace-pre-line">
                    {result.example}
                  </p>
                </div>
              )}

              {result.practiceQuestions.length > 0 && (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Practice questions
                  </h4>
                  {result.practiceQuestions.map((qa, idx) => {
                    const isOpenAnswer = Boolean(openAnswers[idx]);
                    return (
                      <div key={idx} className="rounded-lg border border-slate-200 bg-white">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenAnswers((prev) => ({ ...prev, [idx]: !prev[idx] }))
                          }
                          className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left text-sm font-medium text-slate-900 cursor-pointer"
                        >
                          <span>
                            {idx + 1}. {qa.question}
                          </span>
                          {isOpenAnswer ? (
                            <ChevronUp className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                          ) : (
                            <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                          )}
                        </button>
                        {isOpenAnswer && (
                          <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-xs leading-relaxed text-slate-700">
                            {qa.answer}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/70 cursor-pointer"
          >
            Close
          </button>
          {result && onInsert && (
            <button
              type="button"
              onClick={() => void handleInsertClick()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#1E3A5F] px-5 py-2 text-sm font-medium text-white hover:bg-[#162D4A] cursor-pointer whitespace-nowrap"
            >
              {inserted ? (
                <>
                  <Check className="h-4 w-4" />
                  <span>Added</span>
                </>
              ) : (
                <>
                  <FilePlus2 className="h-4 w-4" />
                  <span>{actionLabel}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
