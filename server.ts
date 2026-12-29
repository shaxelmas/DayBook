import 'dotenv/config';
import dns from 'dns/promises';
import express from 'express';
import fs from 'fs';
import http from 'http';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const FAST_TEXT_MODEL = 'gemini-3.5-flash-lite';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
    timeout: 30000,
  },
});

interface IncomingTask {
  id: string;
  title: string;
  notes?: string;
  dueDate: string;
  dueTime?: string;
  priority: 'high' | 'medium' | 'low';
  category: string;
  estimatedMinutes: number;
  status: 'pending' | 'completed';
}

interface IncomingTimetableItem {
  title: string;
  category: string;
  startTime: string;
  endTime: string;
}

interface PlanRequestBody {
  selectedDate?: string;
  workStart?: string;
  workEnd?: string;
  sleepStart?: string;
  sleepEnd?: string;
  timetableBlocks?: IncomingTimetableItem[];
  focusNote?: string;
  tasks?: IncomingTask[];
}

const PLAN_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: 'A calm, concise 1-2 sentence overview of how to approach the day.',
    },
    prioritizedTasks: {
      type: 'array',
      description: 'Pending tasks ranked from highest to lowest priority for today.',
      items: {
        type: 'object',
        properties: {
          taskId: { type: 'string', description: 'Exact ID from the input task list.' },
          rank: { type: 'integer', description: '1-based priority order.' },
          suggestedPriority: {
            type: 'string',
            enum: ['high', 'medium', 'low'],
            description: 'Recommended priority level.',
          },
          reason: {
            type: 'string',
            description: 'Short, concrete reason for this rank (under 18 words).',
          },
        },
        required: ['taskId', 'rank', 'suggestedPriority', 'reason'],
      },
    },
    scheduleBlocks: {
      type: 'array',
      description: 'Realistic chronological time-blocked schedule for the selected day.',
      items: {
        type: 'object',
        properties: {
          taskId: {
            type: 'string',
            description: 'Exact task ID if tied to a task, or empty string for breaks/buffers.',
          },
          startTime: { type: 'string', description: '24-hour time HH:MM.' },
          endTime: { type: 'string', description: '24-hour time HH:MM.' },
          title: { type: 'string', description: 'Block label.' },
          type: {
            type: 'string',
            enum: ['focus', 'break', 'buffer'],
            description: 'Type of time block.',
          },
          note: { type: 'string', description: 'Brief scheduling tip for this block.' },
        },
        required: ['startTime', 'endTime', 'title', 'type', 'note'],
      },
    },
    suggestions: {
      type: 'array',
      description: '2 to 4 actionable suggestions on structuring the schedule and avoiding missed deadlines.',
      items: { type: 'string' },
    },
  },
  required: ['summary', 'prioritizedTasks', 'scheduleBlocks', 'suggestions'],
};

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function validateDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function validateTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

async function createApp() {
  const app = express();

  const TIMETABLE_IMPORT_CATEGORIES = [
    'Class',
    'Work',
    'Study',
    'Chore',
    'Health',
    'Meal',
    'Commute',
    'Personal',
  ] as const;

  const TIMETABLE_IMPORT_SCHEMA = {
    type: 'object',
    properties: {
      summary: {
        type: 'string',
        description: 'Brief 1-sentence summary of the extracted school, college, or personal schedule.',
      },
      slots: {
        type: 'array',
        description: 'All extracted recurring weekly classes, labs, tutorials, breaks, or routine blocks.',
        items: {
          type: 'object',
          properties: {
            title: {
              type: 'string',
              description: 'Clean activity or subject name, e.g. "Data Structures Lecture" or "Physics Lab".',
            },
            category: {
              type: 'string',
              enum: ['Class', 'Work', 'Study', 'Chore', 'Health', 'Meal', 'Commute', 'Personal'],
            },
            startTime: { type: 'string', description: '24-hour time HH:MM.' },
            endTime: { type: 'string', description: '24-hour time HH:MM.' },
            days: {
              type: 'array',
              description: 'Weekdays as integers: 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat.',
              items: { type: 'integer' },
            },
            notes: {
              type: 'string',
              description: 'Optional room number, teacher, or course code (empty string if none).',
            },
          },
          required: ['title', 'category', 'startTime', 'endTime', 'days', 'notes'],
        },
      },
    },
    required: ['summary', 'slots'],
  };

  const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
  const ALLOWED_TEXT_MIMES = new Set(['text/plain', 'text/csv', 'text/calendar', 'application/csv']);

  app.post('/api/ai/timetable-import', express.json({ limit: '10mb' }), async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'Timetable import is unavailable because no Gemini API key is configured. Check Settings > Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as {
        fileName?: string;
        mimeType?: string;
        fileData?: string;
        rawText?: string;
      };

      const fileName = sanitizeString(body.fileName, 120);
      const rawMime = sanitizeString(body.mimeType, 80).toLowerCase();
      const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      const rawText = sanitizeString(body.rawText, 16000);
      const rawFileData = typeof body.fileData === 'string' ? body.fileData.trim() : '';

      const base64Data = rawFileData.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');

      const hasFile = base64Data.length > 0 && mimeType.length > 0;
      if (!hasFile && !rawText) {
        res.status(400).json({
          error: 'Upload a timetable image, PDF, CSV, or text file, or paste your schedule text.',
        });
        return;
      }

      const instructionLines = [
        'Extract EVERY class, lecture, lab, tutorial, exam block, lunch/break, or recurring activity from this school/college/personal timetable.',
        'Group identical subject+time entries across multiple weekdays into a single slot with all matching days.',
        'Convert ALL times to 24-hour HH:MM format (e.g. 2:30 PM -> 14:30, 9 AM -> 09:00).',
        'Map weekdays as integers: 0=Sunday, 1=Monday, 2=Tuesday, 3=Wednesday, 4=Thursday, 5=Friday, 6=Saturday.',
        'Use category "Class" for lectures/labs/tutorials/subjects, "Meal" for lunch/breakfast/dinner breaks, "Study" for library/self-study, "Work" for shifts/office, "Chore" for chores, "Health" for gym/sports, "Commute" for travel, and "Personal" otherwise.',
        'Include room number, building, professor, or course code in notes if visible; otherwise use an empty string.',
        'Skip blank/free/empty cells. Do not invent classes that are not in the timetable.',
        fileName ? `Source file name: ${fileName}` : '',
      ].filter(Boolean);

      type InputBlock =
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string };

      const inputBlocks: InputBlock[] = [];

      if (hasFile) {
        const estimatedBytes = Math.floor((base64Data.length * 3) / 4);
        if (estimatedBytes > 6 * 1024 * 1024) {
          res.status(413).json({
            error: 'File is too large. Please upload a file under 6 MB.',
          });
          return;
        }
        if (!/^[A-Za-z0-9+/=]+$/.test(base64Data)) {
          res.status(400).json({ error: 'Uploaded file data is invalid. Please try another file.' });
          return;
        }

        if (ALLOWED_IMAGE_MIMES.has(mimeType)) {
          inputBlocks.push({ type: 'image', mime_type: mimeType, data: base64Data });
        } else if (mimeType === 'application/pdf') {
          inputBlocks.push({ type: 'document', mime_type: 'application/pdf', data: base64Data });
        } else if (
          ALLOWED_TEXT_MIMES.has(mimeType) ||
          /\.(txt|csv|ics)$/i.test(fileName)
        ) {
          const decoded = Buffer.from(base64Data, 'base64').toString('utf8').slice(0, 16000);
          inputBlocks.push({ type: 'text', text: `Uploaded timetable file content:\n${decoded}` });
        } else {
          res.status(400).json({
            error: 'Unsupported file type. Upload a PNG, JPG, WebP image, PDF, CSV, TXT, or ICS file.',
          });
          return;
        }
      }

      if (rawText) {
        inputBlocks.push({ type: 'text', text: `Pasted timetable text:\n${rawText}` });
      }

      inputBlocks.push({ type: 'text', text: instructionLines.join('\n') });

      const interaction = await ai.interactions.create({
        model: FAST_TEXT_MODEL,
        system_instruction:
          'You are a precise school and college timetable extractor. Read tables, grids, images, PDFs, CSVs, and ICS calendars accurately and return clean structured recurring slots in valid JSON matching the schema.',
        input: inputBlocks,
        store: false,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: TIMETABLE_IMPORT_SCHEMA,
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({ error: 'Could not extract slots from that timetable. Try a clearer image or paste text.' });
        return;
      }

      const cleanedOutput = rawOutput
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      let parsed: { summary?: unknown; slots?: unknown };
      try {
        parsed = JSON.parse(cleanedOutput) as { summary?: unknown; slots?: unknown };
      } catch {
        res.status(502).json({ error: 'Could not parse the extracted timetable. Please try again.' });
        return;
      }

      const rawSlots = Array.isArray(parsed.slots) ? parsed.slots.slice(0, 50) : [];
      const seenKeys = new Set<string>();
      const validCatSet = new Set<string>(TIMETABLE_IMPORT_CATEGORIES);

      const slots = rawSlots
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s) => {
          const title = sanitizeString(s.title, 120);
          const startTime = sanitizeString(s.startTime, 5);
          const endTime = sanitizeString(s.endTime, 5);
          if (!title || !validateTime(startTime) || !validateTime(endTime)) return null;
          if (endTime <= startTime) return null;

          const rawCat = sanitizeString(s.category, 24);
          const category = validCatSet.has(rawCat)
            ? (rawCat as (typeof TIMETABLE_IMPORT_CATEGORIES)[number])
            : 'Class';

          const rawDays = Array.isArray(s.days) ? s.days : [];
          const cleanDays = Array.from(
            new Set(
              rawDays
                .map((d) => Number(d))
                .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
            )
          ).sort((a, b) => a - b);
          const days = cleanDays.length > 0 ? cleanDays : [1, 2, 3, 4, 5];

          const notes = sanitizeString(s.notes, 300);
          const dedupeKey = `${title.toLowerCase()}|${startTime}|${endTime}|${days.join(',')}`;
          if (seenKeys.has(dedupeKey)) return null;
          seenKeys.add(dedupeKey);

          return { title, category, startTime, endTime, days, notes };
        })
        .filter((s): s is NonNullable<typeof s> => s !== null)
        .slice(0, 40);

      if (slots.length === 0) {
        res.status(422).json({
          error: 'No valid class or activity time slots were found. Try a sharper photo, PDF, or pasted text.',
        });
        return;
      }

      res.json({
        summary:
          sanitizeString(parsed.summary, 300) ||
          `Extracted ${slots.length} timetable slot${slots.length === 1 ? '' : 's'}.`,
        slots,
      });
    } catch (error) {
      console.error('AI timetable import error:', error);
      const message = error instanceof Error ? error.message : 'Unexpected error reading timetable.';
      const status =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
            ? 403
            : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'AI request quota reached. Please wait a moment or check Settings > Secrets.'
            : status === 403
              ? 'Please check your Gemini API key in Settings > Secrets.'
              : `Unable to read timetable right now: ${message}`,
      });
    }
  });

  const SYLLABUS_BREAKDOWN_SCHEMA = {
    type: 'object',
    properties: {
      summary: {
        type: 'string',
        description: 'Brief 1-sentence overview of the subject syllabus structure.',
      },
      items: {
        type: 'array',
        description: 'Ordered checklist topics extracted or structured from the syllabus (max 40).',
        items: {
          type: 'object',
          properties: {
            unitLabel: {
              type: 'string',
              description: 'Short unit/module/chapter label, e.g. "Unit 1 · Foundations".',
            },
            title: {
              type: 'string',
              description: 'Clear checklist topic title.',
            },
            details: {
              type: 'string',
              description: 'Short subtopics or key concepts covered (empty string if none).',
            },
            estimatedMinutes: {
              type: 'integer',
              description: 'Realistic study time in minutes (15 to 240).',
            },
          },
          required: ['unitLabel', 'title', 'details', 'estimatedMinutes'],
        },
      },
    },
    required: ['summary', 'items'],
  };

  app.post('/api/ai/syllabus-breakdown', express.json({ limit: '10mb' }), async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'AI syllabus breakdown is unavailable because no Gemini API key is configured. Check Settings > Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as {
        subjectTitle?: string;
        subjectLabel?: string;
        rawText?: string;
        fileName?: string;
        mimeType?: string;
        fileData?: string;
      };

      const subjectTitle = sanitizeString(body.subjectTitle, 120) || 'Subject';
      const subjectLabel = sanitizeString(body.subjectLabel, 80);
      const rawText = sanitizeString(body.rawText, 16000);
      const fileName = sanitizeString(body.fileName, 120);
      const rawMime = sanitizeString(body.mimeType, 80).toLowerCase();
      const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      const base64Data = (typeof body.fileData === 'string' ? body.fileData.trim() : '')
        .replace(/^data:[^;]+;base64,/i, '')
        .replace(/\s+/g, '');

      type InputBlock =
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string };

      const inputBlocks: InputBlock[] = [];
      if (base64Data && mimeType) {
        const estimatedBytes = Math.floor((base64Data.length * 3) / 4);
        if (estimatedBytes > 6 * 1024 * 1024) {
          res.status(413).json({ error: 'File is too large. Please upload a file under 6 MB.' });
          return;
        }
        if (!/^[A-Za-z0-9+/=]+$/.test(base64Data)) {
          res.status(400).json({ error: 'Uploaded file data is invalid.' });
          return;
        }
        if (ALLOWED_IMAGE_MIMES.has(mimeType)) {
          inputBlocks.push({ type: 'image', mime_type: mimeType, data: base64Data });
        } else if (mimeType === 'application/pdf') {
          inputBlocks.push({ type: 'document', mime_type: 'application/pdf', data: base64Data });
        } else if (ALLOWED_TEXT_MIMES.has(mimeType) || /\.(txt|csv|md)$/i.test(fileName)) {
          const decoded = Buffer.from(base64Data, 'base64').toString('utf8').slice(0, 16000);
          inputBlocks.push({ type: 'text', text: `Uploaded syllabus file content:\n${decoded}` });
        } else {
          res.status(400).json({ error: 'Upload a PNG, JPG, WebP image, PDF, TXT, or CSV syllabus.' });
          return;
        }
      }

      if (rawText) {
        inputBlocks.push({ type: 'text', text: `Pasted syllabus:\n${rawText}` });
      }

      inputBlocks.push({
        type: 'text',
        text: [
          `Subject Notebook: ${subjectTitle}`,
          subjectLabel ? `Level/Context: ${subjectLabel}` : '',
          rawText || base64Data
            ? 'Break this syllabus cleanly into an ordered, practical study checklist grouped by unit/module (max 36 items). Keep every topic concise and actionable so the student can tick items off as they finish studying.'
            : 'No syllabus was pasted yet — generate a realistic, well-structured standard study syllabus checklist (12 to 20 topics across 3 to 5 units) for this subject so the student can start tracking progress right away.',
          'Assign realistic estimatedMinutes (20 to 120) per topic.',
        ]
          .filter(Boolean)
          .join('\n'),
      });

      const interaction = await ai.interactions.create({
        model: FAST_TEXT_MODEL,
        system_instruction:
          'You are an academic study planner. Convert course syllabi (text, photos, or PDFs) into clear, sequential unit-by-unit study checklists. Always return valid JSON matching the schema.',
        input: inputBlocks,
        store: false,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: SYLLABUS_BREAKDOWN_SCHEMA,
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({ error: 'Could not break down the syllabus. Please try again.' });
        return;
      }

      const cleanedOutput = rawOutput
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      let parsed: { summary?: unknown; items?: unknown };
      try {
        parsed = JSON.parse(cleanedOutput) as { summary?: unknown; items?: unknown };
      } catch {
        res.status(502).json({ error: 'Could not parse the generated syllabus checklist. Please try again.' });
        return;
      }

      const rawItems = Array.isArray(parsed.items) ? parsed.items.slice(0, 40) : [];
      const items = rawItems
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => {
          const title = sanitizeString(item.title, 180);
          if (!title) return null;
          const minsRaw = Number(item.estimatedMinutes);
          const estimatedMinutes = Number.isFinite(minsRaw)
            ? Math.max(5, Math.min(480, Math.round(minsRaw)))
            : 45;
          return {
            unitLabel: sanitizeString(item.unitLabel, 80) || 'Unit 1',
            title,
            details: sanitizeString(item.details, 400),
            estimatedMinutes,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (items.length === 0) {
        res.status(422).json({ error: 'No syllabus topics could be extracted. Try pasting clearer text.' });
        return;
      }

      res.json({
        summary:
          sanitizeString(parsed.summary, 300) ||
          `Structured ${items.length} syllabus checklist topics for ${subjectTitle}.`,
        items,
      });
    } catch (error) {
      console.error('AI syllabus breakdown error:', error);
      const message = error instanceof Error ? error.message : 'Unexpected error breaking down syllabus.';
      res.status(500).json({ error: `Unable to break down syllabus right now: ${message}` });
    }
  });

  const NOTE_EXPLAIN_SCHEMA = {
    type: 'object',
    properties: {
      headline: {
        type: 'string',
        description: 'Short, clear title for this explanation.',
      },
      explanation: {
        type: 'string',
        description: 'Clear, engaging, easy-to-follow explanation tailored to the chosen mode (2-4 crisp paragraphs or structured text).',
      },
      keyPoints: {
        type: 'array',
        description: '3 to 6 crisp bullet takeaways or exam-ready facts.',
        items: { type: 'string' },
      },
      example: {
        type: 'string',
        description: 'One concrete real-world analogy, formula walkthrough, or worked example (empty string if not needed).',
      },
      practiceQuestions: {
        type: 'array',
        description: '2 to 4 quick self-test questions with short accurate answers (include whenever helpful, especially for quiz/exam mode).',
        items: {
          type: 'object',
          properties: {
            question: { type: 'string' },
            answer: { type: 'string' },
          },
          required: ['question', 'answer'],
        },
      },
    },
    required: ['headline', 'explanation', 'keyPoints', 'example', 'practiceQuestions'],
  };

  app.use(express.json({ limit: '128kb' }));

  app.post('/api/ai/note-explain', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'AI explanation is unavailable because no Gemini API key is configured. Check Settings > Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as {
        subject?: string;
        noteTitle?: string;
        noteContent?: string;
        topic?: string;
        mode?: string;
        question?: string;
      };

      const subject = sanitizeString(body.subject, 120);
      const noteTitle = sanitizeString(body.noteTitle, 160);
      const noteContent = sanitizeString(body.noteContent, 10000);
      const topic = sanitizeString(body.topic, 200);
      const question = sanitizeString(body.question, 500);
      const modeRaw = sanitizeString(body.mode, 16);
      const mode =
        modeRaw === 'summary' || modeRaw === 'exam' || modeRaw === 'quiz' || modeRaw === 'ask'
          ? modeRaw
          : 'simple';

      if (!noteTitle && !noteContent && !topic && !question) {
        res.status(400).json({ error: 'Write some note content, enter a topic, or ask a question first.' });
        return;
      }

      const modeInstructions: Record<string, string> = {
        simple:
          'Explain the concepts in plain, intuitive language a student immediately understands, using everyday intuition without losing accuracy.',
        summary:
          'Distill this into a crisp, high-signal summary with structured key takeaways so the student can revise fast.',
        exam:
          'Turn this into exam-ready revision points: highlight definitions, formulas, distinctions, and common mistakes examiners test.',
        quiz:
          'Explain briefly, then generate 4 strong self-test practice questions (from recall to conceptual application) with clear concise answers.',
        ask:
          'Answer the student’s specific question clearly and accurately using the note context, then highlight the key points to remember.',
      };

      const prompt = [
        subject ? `Subject: ${subject}` : '',
        topic ? `Focus Topic: ${topic}` : '',
        noteTitle ? `Note Title: ${noteTitle}` : '',
        noteContent ? `Note Content:\n"""\n${noteContent}\n"""` : '',
        question ? `Student Question: ${question}` : '',
        '',
        `Mode: ${mode}`,
        `Task: ${modeInstructions[mode]}`,
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: FAST_TEXT_MODEL,
        system_instruction:
          'You are a patient, crystal-clear subject tutor inside a student notebook app. Make difficult concepts effortless to grasp while keeping every technical fact accurate. Always return valid JSON matching the schema.',
        input: prompt,
        store: false,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: NOTE_EXPLAIN_SCHEMA,
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({ error: 'Could not generate explanation. Please try again.' });
        return;
      }

      const cleanedOutput = rawOutput
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(cleanedOutput) as Record<string, unknown>;
      } catch {
        res.status(502).json({ error: 'Could not parse explanation. Please try again.' });
        return;
      }

      const rawPoints = Array.isArray(parsed.keyPoints) ? parsed.keyPoints : [];
      const rawQuestions = Array.isArray(parsed.practiceQuestions) ? parsed.practiceQuestions : [];

      res.json({
        headline: sanitizeString(parsed.headline, 160) || topic || noteTitle || 'Explanation',
        explanation: sanitizeString(parsed.explanation, 5000),
        keyPoints: rawPoints.map((p) => sanitizeString(p, 300)).filter(Boolean).slice(0, 8),
        example: sanitizeString(parsed.example, 1200),
        practiceQuestions: rawQuestions
          .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object'))
          .map((q) => ({
            question: sanitizeString(q.question, 300),
            answer: sanitizeString(q.answer, 600),
          }))
          .filter((q) => q.question && q.answer)
          .slice(0, 5),
      });
    } catch (error) {
      console.error('AI note explain error:', error);
      const message = error instanceof Error ? error.message : 'Unexpected error explaining note.';
      res.status(500).json({ error: `Unable to explain right now: ${message}` });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/ai/plan', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'AI scheduling is unavailable right now because no Gemini API key is configured. Check Settings > Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as PlanRequestBody;
      const selectedDate = sanitizeString(body.selectedDate, 10);
      if (!validateDate(selectedDate)) {
        res.status(400).json({ error: 'Please provide a valid selectedDate (YYYY-MM-DD).' });
        return;
      }

      const workStartRaw = sanitizeString(body.workStart, 5);
      const workEndRaw = sanitizeString(body.workEnd, 5);
      const workStart = validateTime(workStartRaw) ? workStartRaw : '09:00';
      const workEnd = validateTime(workEndRaw) ? workEndRaw : '18:00';
      const focusNote = sanitizeString(body.focusNote, 400);

      const rawTasks = Array.isArray(body.tasks) ? body.tasks.slice(0, 40) : [];
      const pendingTasks = rawTasks
        .filter((t) => t && typeof t === 'object' && t.status !== 'completed')
        .map((t) => ({
          id: sanitizeString(t.id, 128),
          title: sanitizeString(t.title, 160),
          notes: sanitizeString(t.notes, 300),
          dueDate: validateDate(sanitizeString(t.dueDate, 10)) ? sanitizeString(t.dueDate, 10) : selectedDate,
          dueTime: validateTime(sanitizeString(t.dueTime, 5)) ? sanitizeString(t.dueTime, 5) : '',
          priority: (t.priority === 'high' || t.priority === 'low' ? t.priority : 'medium') as
            | 'high'
            | 'medium'
            | 'low',
          category: sanitizeString(t.category, 40) || 'Personal',
          estimatedMinutes:
            typeof t.estimatedMinutes === 'number' && Number.isFinite(t.estimatedMinutes)
              ? Math.max(5, Math.min(480, Math.round(t.estimatedMinutes)))
              : 30,
        }))
        .filter((t) => t.id && t.title);

      if (pendingTasks.length === 0) {
        res.status(400).json({
          error: 'Add at least one pending task for this day or upcoming deadline before generating a schedule.',
        });
        return;
      }

      const sleepStartRaw = sanitizeString(body.sleepStart, 5);
      const sleepEndRaw = sanitizeString(body.sleepEnd, 5);
      const sleepLine =
        validateTime(sleepStartRaw) && validateTime(sleepEndRaw)
          ? `Sleep schedule (protected rest): ${sleepStartRaw} to ${sleepEndRaw}`
          : '';
      const fixedBlocks = Array.isArray(body.timetableBlocks)
        ? body.timetableBlocks
            .slice(0, 20)
            .filter((b) => b && typeof b === 'object')
            .map((b) => ({
              title: sanitizeString(b.title, 80),
              category: sanitizeString(b.category, 24),
              startTime: validateTime(sanitizeString(b.startTime, 5)) ? sanitizeString(b.startTime, 5) : '',
              endTime: validateTime(sanitizeString(b.endTime, 5)) ? sanitizeString(b.endTime, 5) : '',
            }))
            .filter((b) => b.title && b.startTime && b.endTime)
        : [];

      const prompt = [
        `Target date: ${selectedDate}`,
        `Preferred active window: ${workStart} to ${workEnd} (24h local time)`,
        sleepLine,
        fixedBlocks.length > 0
          ? `Fixed classes/chores/routine already occupying time today (DO NOT schedule tasks over these slots):\n${fixedBlocks.map((b) => `- ${b.startTime}–${b.endTime}: ${b.title} (${b.category})`).join('\n')}`
          : '',
        focusNote ? `User energy/context note: ${focusNote}` : 'User energy/context note: None provided.',
        'Pending tasks to prioritize and schedule:',
        JSON.stringify(pendingTasks, null, 2),
        '',
        'Instructions:',
        '- Rank ALL provided pending tasks using exact taskId values.',
        '- Flag overdue tasks (dueDate < target date) and hard-deadline tasks (specific dueTime) appropriately.',
        '- Build a realistic chronological schedule for the target date within the active window and around any fixed classes/chores/sleep time, including short breaks or a buffer block so the day is sustainable.',
        '- Group deep focus work earlier when possible and batch quick errands/admin.',
        '- Keep all explanations crisp, warm, practical, and free of filler.',
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: FAST_TEXT_MODEL,
        system_instruction:
          'You are a calm, practical executive scheduling coach. Prioritize tasks rigorously by deadline urgency, impact, and realistic time budgets. Never invent fake task IDs. Always return valid JSON matching the requested schema.',
        input: prompt,
        store: false,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: PLAN_RESPONSE_SCHEMA,
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({ error: 'The planner did not return a schedule. Please try again.' });
        return;
      }

      const cleanedOutput = rawOutput
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      let rawParsed: Record<string, unknown>;
      try {
        rawParsed = JSON.parse(cleanedOutput) as Record<string, unknown>;
      } catch {
        res.status(502).json({ error: 'Could not parse the generated schedule. Please try again.' });
        return;
      }

      const validTaskIdSet = new Set(pendingTasks.map((t) => t.id));
      const taskById = new Map(pendingTasks.map((t) => [t.id, t]));

      const rawPrioritized = Array.isArray(rawParsed.prioritizedTasks)
        ? rawParsed.prioritizedTasks
        : [];
      const seenTaskIds = new Set<string>();
      const prioritizedTasks = rawPrioritized
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item, idx) => {
          const taskId = sanitizeString(item.taskId, 128);
          if (!taskId || !validTaskIdSet.has(taskId) || seenTaskIds.has(taskId)) return null;
          seenTaskIds.add(taskId);
          const p = sanitizeString(item.suggestedPriority, 16).toLowerCase();
          const suggestedPriority: 'high' | 'medium' | 'low' =
            p === 'high' || p === 'low' ? p : 'medium';
          const rankRaw = Number(item.rank);
          const rank =
            Number.isFinite(rankRaw) && rankRaw >= 1
              ? Math.min(1000, Math.round(rankRaw))
              : idx + 1;
          return {
            taskId,
            rank,
            suggestedPriority,
            reason: sanitizeString(item.reason, 240) || 'Scheduled based on deadline and effort.',
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      // Ensure every input task appears in prioritizedTasks even if the model missed one
      for (const task of pendingTasks) {
        if (!seenTaskIds.has(task.id)) {
          prioritizedTasks.push({
            taskId: task.id,
            rank: prioritizedTasks.length + 1,
            suggestedPriority: task.priority,
            reason: 'Included to keep your day complete.',
          });
        }
      }

      const rawBlocks = Array.isArray(rawParsed.scheduleBlocks) ? rawParsed.scheduleBlocks : [];
      const scheduleBlocks = rawBlocks
        .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
        .map((b) => {
          const startTime = sanitizeString(b.startTime, 5);
          const endTime = sanitizeString(b.endTime, 5);
          if (!validateTime(startTime) || !validateTime(endTime)) return null;
          const candidateId = sanitizeString(b.taskId, 128);
          const taskId = candidateId && validTaskIdSet.has(candidateId) ? candidateId : '';
          const typeRaw = sanitizeString(b.type, 16).toLowerCase();
          const type: 'focus' | 'break' | 'buffer' =
            typeRaw === 'break' || typeRaw === 'buffer' ? typeRaw : 'focus';
          const fallbackTitle = taskId ? taskById.get(taskId)?.title || 'Task block' : 'Break';
          return {
            taskId,
            startTime,
            endTime,
            title: sanitizeString(b.title, 160) || fallbackTitle,
            type,
            note: sanitizeString(b.note, 240),
          };
        })
        .filter((b): b is NonNullable<typeof b> => b !== null);

      const rawSuggestions = Array.isArray(rawParsed.suggestions) ? rawParsed.suggestions : [];
      const suggestions = rawSuggestions
        .map((s) => sanitizeString(s, 280))
        .filter(Boolean)
        .slice(0, 6);

      const normalized = {
        summary:
          sanitizeString(rawParsed.summary, 400) ||
          'Here is a balanced order and schedule for your pending tasks.',
        prioritizedTasks,
        scheduleBlocks,
        suggestions,
      };

      res.json(normalized);
    } catch (error) {
      console.error('AI plan error:', error);
      const message = error instanceof Error ? error.message : 'Unexpected error generating schedule.';
      const status =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
            ? 403
            : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'AI request quota reached. Please wait a moment or check your billing-enabled key in Settings > Secrets.'
            : status === 403
              ? 'Please check your Gemini API key in Settings > Secrets.'
              : `Unable to build schedule right now: ${message}`,
      });
    }
  });

  const COURSE_TARGET_ITEM_SCHEMA = {
    type: 'object',
    properties: {
      periodIndex: { type: 'integer', description: '1-based index of the day, week, or month.' },
      periodLabel: {
        type: 'string',
        description: 'Short label like "Day 1 · Dec 28", "Week 1 · Dec 28 – Jan 3", or "Month 1 · January".',
      },
      title: { type: 'string', description: 'Concise milestone headline for this period.' },
      lessonsCount: { type: 'integer', description: 'Estimated number of videos or lessons to finish.' },
      estimatedMinutes: { type: 'integer', description: 'Total study minutes needed for this period.' },
      dailyEffort: {
        type: 'string',
        description: 'Concrete daily work required, e.g. "45 min/day · 2 videos (5 days/week)".',
      },
      topics: {
        type: 'string',
        description: 'Newline-separated list of specific playlist videos, chapters, or syllabus topics.',
      },
    },
    required: ['periodIndex', 'periodLabel', 'title', 'lessonsCount', 'estimatedMinutes', 'dailyEffort', 'topics'],
  };

  const COURSE_PLAN_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
      summary: {
        type: 'string',
        description: 'Concise 1-2 sentence overview of total workload and roadmap strategy.',
      },
      paceRecommendation: {
        type: 'string',
        description: 'Specific daily and weekly effort required to finish by the target date.',
      },
      requiredDailyMinutes: {
        type: 'integer',
        description: 'Average study minutes required per active study day.',
      },
      requiredWeeklyHours: {
        type: 'number',
        description: 'Total study hours required per week.',
      },
      isRealistic: {
        type: 'boolean',
        description: 'Whether the target date is achievable within the user hours per week.',
      },
      adjustmentTip: {
        type: 'string',
        description: 'Practical tip if the schedule is tight or relaxed.',
      },
      dailyTargets: {
        type: 'array',
        description: 'Actionable day-by-day study targets starting from startDate (up to 14 active study days covering the opening stretch of the course).',
        items: COURSE_TARGET_ITEM_SCHEMA,
      },
      monthlyTargets: {
        type: 'array',
        description: 'High-level monthly milestones spanning from start date to target date.',
        items: COURSE_TARGET_ITEM_SCHEMA,
      },
      weeklyTargets: {
        type: 'array',
        description: 'Actionable weekly breakdown (max 16 weeks) covering all syllabus items.',
        items: COURSE_TARGET_ITEM_SCHEMA,
      },
    },
    required: [
      'summary',
      'paceRecommendation',
      'requiredDailyMinutes',
      'requiredWeeklyHours',
      'isRealistic',
      'adjustmentTip',
      'dailyTargets',
      'monthlyTargets',
      'weeklyTargets',
    ],
  };

  app.post('/api/ai/course-plan', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'AI course planning is unavailable because no Gemini API key is configured. Check Settings > Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as {
        title?: string;
        sourceType?: string;
        sourceUrl?: string;
        rawSyllabus?: string;
        totalLessons?: number;
        totalHours?: number;
        startDate?: string;
        targetCompletionDate?: string;
        hoursPerWeek?: number;
        studyDaysPerWeek?: number;
      };

      const title = sanitizeString(body.title, 160);
      if (!title) {
        res.status(400).json({ error: 'Please provide a course or playlist title.' });
        return;
      }

      const sourceType = sanitizeString(body.sourceType, 20) || 'youtube';
      const sourceUrl = sanitizeString(body.sourceUrl, 400);
      const rawSyllabus = sanitizeString(body.rawSyllabus, 8000);
      const startDate = validateDate(sanitizeString(body.startDate, 10))
        ? sanitizeString(body.startDate, 10)
        : new Date().toISOString().slice(0, 10);
      const targetCompletionDate = validateDate(sanitizeString(body.targetCompletionDate, 10))
        ? sanitizeString(body.targetCompletionDate, 10)
        : '';

      if (!targetCompletionDate) {
        res.status(400).json({ error: 'Please pick a target completion date.' });
        return;
      }

      const totalLessons =
        typeof body.totalLessons === 'number' && Number.isFinite(body.totalLessons)
          ? Math.max(1, Math.min(500, Math.round(body.totalLessons)))
          : 12;
      const totalHours =
        typeof body.totalHours === 'number' && Number.isFinite(body.totalHours)
          ? Math.max(0.5, Math.min(1000, Number(body.totalHours)))
          : Math.max(1, Math.round(totalLessons * 0.5));
      const hoursPerWeek =
        typeof body.hoursPerWeek === 'number' && Number.isFinite(body.hoursPerWeek)
          ? Math.max(0.5, Math.min(100, Number(body.hoursPerWeek)))
          : 6;
      const studyDaysPerWeek =
        typeof body.studyDaysPerWeek === 'number' && Number.isFinite(body.studyDaysPerWeek)
          ? Math.max(1, Math.min(7, Math.round(body.studyDaysPerWeek)))
          : 5;

      const prompt = [
        `Course/Playlist: ${title}`,
        `Format: ${sourceType}`,
        sourceUrl ? `Source URL (context only): ${sourceUrl}` : '',
        `Start Date: ${startDate}`,
        `Target Completion Date: ${targetCompletionDate}`,
        `Estimated Total Lessons/Videos: ${totalLessons}`,
        `Estimated Total Study Hours (including practice/notes): ${totalHours}`,
        `User Available Hours/Week: ${hoursPerWeek}`,
        `Active Study Days/Week: ${studyDaysPerWeek}`,
        '',
        rawSyllabus
          ? `Pasted Syllabus / Playlist Items:\n${rawSyllabus}`
          : 'No detailed syllabus pasted — infer a realistic sequential structure based on the course title and lesson count.',
        '',
        'Instructions:',
        '- Compute exact requiredWeeklyHours and requiredDailyMinutes across the active days per week so the user knows precisely how much work they must do to finish on time.',
        '- Compare requiredWeeklyHours against the user available hoursPerWeek to set isRealistic honestly.',
        '- Break the course into actionable dailyTargets (next 7 to 14 study days starting from startDate, labeled like "Day 1 · Dec 28", "Day 2 · Dec 29"), clear monthlyTargets (up to 6 months), and weeklyTargets (up to 16 weeks).',
        '- Reference actual topic/video names from the pasted syllabus whenever provided.',
        '- Keep every dailyEffort crisp and measurable (e.g., "50 min/day · 2 videos + short notes").',
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: FAST_TEXT_MODEL,
        system_instruction:
          'You are a practical academic and self-study planner. Break courses, syllabi, and YouTube playlists into realistic daily, weekly, and monthly milestones with exact, honest daily effort calculations. Always return valid JSON matching the schema.',
        input: prompt,
        store: false,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: COURSE_PLAN_RESPONSE_SCHEMA,
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({ error: 'The planner did not return a course roadmap. Please try again.' });
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawOutput);
      } catch {
        res.status(502).json({ error: 'Could not parse the generated roadmap. Please try again.' });
        return;
      }

      res.json(parsed);
    } catch (error) {
      console.error('AI course plan error:', error);
      const message = error instanceof Error ? error.message : 'Unexpected error creating course plan.';
      const status =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
            ? 403
            : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'AI request quota reached. Please wait a moment or check your billing-enabled key in Settings > Secrets.'
            : status === 403
              ? 'Please check your Gemini API key in Settings > Secrets.'
              : `Unable to split course right now: ${message}`,
      });
    }
  });

  const COURSE_ESTIMATE_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
      totalLessons: {
        type: 'integer',
        description: 'Estimated total number of videos, lectures, or chapters.',
      },
      totalHours: {
        type: 'number',
        description: 'Estimated total study hours including reasonable practice/note-taking buffer (rounded to nearest 0.5).',
      },
      averageLessonMinutes: {
        type: 'integer',
        description: 'Average minutes per lesson/video.',
      },
      confidence: {
        type: 'string',
        enum: ['high', 'medium', 'estimated'],
        description: 'high if explicit durations were pasted, medium if well-known course/playlist, estimated if inferred.',
      },
      reasoning: {
        type: 'string',
        description: 'Concise 1-2 sentence explanation of how the duration was calculated.',
      },
    },
    required: ['totalLessons', 'totalHours', 'averageLessonMinutes', 'confidence', 'reasoning'],
  };

  app.post('/api/ai/course-estimate', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'AI duration estimation is unavailable because no Gemini API key is configured. Check Settings > Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as {
        title?: string;
        sourceType?: string;
        sourceUrl?: string;
        rawSyllabus?: string;
      };

      const title = sanitizeString(body.title, 160);
      const rawSyllabus = sanitizeString(body.rawSyllabus, 8000);
      const sourceType = sanitizeString(body.sourceType, 20) || 'youtube';
      const sourceUrl = sanitizeString(body.sourceUrl, 400);

      if (!title && !rawSyllabus) {
        res.status(400).json({ error: 'Enter a course title or paste playlist/syllabus items first.' });
        return;
      }

      const prompt = [
        `Course or Playlist Title: ${title || 'Untitled course'}`,
        `Format: ${sourceType}`,
        sourceUrl ? `Source URL (context only, do not pretend to crawl it): ${sourceUrl}` : '',
        rawSyllabus
          ? `Pasted Syllabus / Playlist Items:\n${rawSyllabus}`
          : 'No syllabus pasted. Estimate realistic lesson count and total duration for a typical complete course with this title.',
        '',
        'Instructions:',
        '- If explicit timestamps/durations (like 1:15:30, 42:10, 45m, 2h) are present in the syllabus, sum them accurately and mark confidence "high".',
        '- If items are listed without durations, estimate realistic lengths per item based on the topic complexity and format.',
        '- Include a light ~15-20% note-taking/practice buffer if helpful, and explain briefly in reasoning.',
        '- Round totalHours to the nearest 0.5.',
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: FAST_TEXT_MODEL,
        system_instruction:
          'You are an accurate curriculum duration estimator. Calculate realistic course length and lesson counts from pasted playlists, syllabi, or well-known course titles. Always return valid JSON matching the schema.',
        input: prompt,
        store: false,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: COURSE_ESTIMATE_RESPONSE_SCHEMA,
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({ error: 'Could not estimate duration. Please try again.' });
        return;
      }

      let parsed: {
        totalLessons?: number;
        totalHours?: number;
        averageLessonMinutes?: number;
        confidence?: string;
        reasoning?: string;
      };
      try {
        parsed = JSON.parse(rawOutput);
      } catch {
        res.status(502).json({ error: 'Could not parse the duration estimate. Please try again.' });
        return;
      }

      const totalLessons = Math.max(1, Math.min(500, Math.round(Number(parsed.totalLessons) || 12)));
      const totalHours = Math.max(0.5, Math.min(1000, Math.round((Number(parsed.totalHours) || 6) * 2) / 2));
      const averageLessonMinutes = Math.max(
        5,
        Math.min(480, Math.round(Number(parsed.averageLessonMinutes) || (totalHours * 60) / totalLessons))
      );
      const confidence =
        parsed.confidence === 'high' || parsed.confidence === 'medium' ? parsed.confidence : 'estimated';

      res.json({
        totalLessons,
        totalHours,
        averageLessonMinutes,
        confidence,
        reasoning: sanitizeString(parsed.reasoning, 400) || 'Estimated from the provided course details.',
      });
    } catch (error) {
      console.error('AI course estimate error:', error);
      const message = error instanceof Error ? error.message : 'Unexpected error estimating duration.';
      const status =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
            ? 403
            : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'AI request quota reached. Please wait a moment or check Settings > Secrets.'
            : status === 403
              ? 'Please check your Gemini API key in Settings > Secrets.'
              : `Unable to estimate duration right now: ${message}`,
      });
    }
  });

  app.post('/api/ai/diary-companion', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'Diary companion is unavailable because no Gemini API key is configured. Check Settings > Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as {
        entryDate?: string;
        mood?: string;
        entryTitle?: string;
        entryContent?: string;
        includeEntryContext?: boolean;
        messages?: Array<{ role?: string; text?: string }>;
      };

      const rawMessages = Array.isArray(body.messages) ? body.messages.slice(-20) : [];
      const cleanMessages = rawMessages
        .filter((m) => m && typeof m === 'object')
        .map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          text: sanitizeString(m.text, 4000),
        }))
        .filter((m) => m.text.length > 0);

      if (cleanMessages.length === 0) {
        res.status(400).json({ error: 'Write a message to start the conversation.' });
        return;
      }

      const includeContext = body.includeEntryContext !== false;
      const entryDate = sanitizeString(body.entryDate, 10);
      const mood = sanitizeString(body.mood, 30);
      const entryTitle = sanitizeString(body.entryTitle, 140);
      const entryContent = sanitizeString(body.entryContent, 6000);

      const contextLines: string[] = [];
      if (includeContext) {
        if (entryDate) contextLines.push(`Diary date: ${entryDate}`);
        if (mood) contextLines.push(`Current mood selected: ${mood}`);
        if (entryTitle) contextLines.push(`Entry headline: ${entryTitle}`);
        if (entryContent) contextLines.push(`Today's diary note:\n"""\n${entryContent}\n"""`);
      }

      const transcript = cleanMessages
        .map((m) => `${m.role === 'assistant' ? 'Companion' : 'User'}: ${m.text}`)
        .join('\n\n');

      const prompt = [
        contextLines.length > 0
          ? `Private journal context:\n${contextLines.join('\n')}`
          : 'Private journal context: Not shared for this message.',
        '',
        'Conversation so far:',
        transcript,
        '',
        'Reply thoughtfully as Companion to the User\'s latest message.',
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: FAST_TEXT_MODEL,
        system_instruction: [
          'You are a warm, calm, wise reflection companion built inside a private personal diary.',
          'Listen deeply, acknowledge emotions sincerely without sounding scripted or clinical, and offer clear, grounded, practical guidance when the user feels stuck, overwhelmed, uncertain, or asks for advice.',
          'Keep replies conversational, compassionate, and concise (usually 1-3 short paragraphs). Ask at most one gentle follow-up question when it genuinely helps them reflect.',
          'Do not pretend to be a licensed therapist, doctor, or lawyer. If a user mentions self-harm, hopelessness about staying alive, or immediate danger, respond with deep care and gently encourage reaching out right away to a trusted person or a local crisis lifeline (such as calling/texting 988 in the US/Canada or visiting findahelpline.com worldwide).',
        ].join(' '),
        input: prompt,
        store: false,
        generation_config: { thinking_level: 'minimal' },
      });

      const reply = interaction.output_text?.trim();
      if (!reply) {
        res.status(502).json({ error: 'Did not receive a response. Please try again.' });
        return;
      }

      res.json({ reply: reply.slice(0, 4000) });
    } catch (error) {
      console.error('AI diary companion error:', error);
      const message = error instanceof Error ? error.message : 'Unexpected error generating reply.';
      const status =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
            ? 403
            : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'AI request quota reached. Please wait a moment or check Settings > Secrets.'
            : status === 403
              ? 'Please check your Gemini API key in Settings > Secrets.'
              : `Unable to reply right now: ${message}`,
      });
    }
  });

  // --- Monthly Expense Tracker AI Coach ---
  const EXPENSE_ADVICE_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
      summary: {
        type: 'string',
        description: 'Crisp 1-2 sentence overview of monthly budget pacing and remaining balance.',
      },
      healthStatus: {
        type: 'string',
        enum: ['on_track', 'caution', 'over_budget'],
        description: 'Overall budget health indicator.',
      },
      avoidableTotalEstimate: {
        type: 'number',
        description: 'Estimated total savings possible this month by trimming discretionary or avoidable spends.',
      },
      safeDailySpend: {
        type: 'number',
        description: 'Recommended daily spending cap for the remaining days of the month.',
      },
      avoidableExpenses: {
        type: 'array',
        description: 'Specific expenses from the user list that could be avoided, reduced, or substituted.',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            category: { type: 'string' },
            amount: { type: 'number' },
            reason: { type: 'string', description: 'Short explanation of why this expense is avoidable or high.' },
            alternative: { type: 'string', description: 'Practical lower-cost alternative or habit.' },
          },
          required: ['title', 'category', 'amount', 'reason', 'alternative'],
        },
      },
      actionPlan: {
        type: 'array',
        description: '3 to 5 concise, practical money-management steps tailored to the user numbers.',
        items: { type: 'string' },
      },
    },
    required: [
      'summary',
      'healthStatus',
      'avoidableTotalEstimate',
      'safeDailySpend',
      'avoidableExpenses',
      'actionPlan',
    ],
  };

  app.post('/api/ai/expense-advice', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'AI money coaching is unavailable because no Gemini API key is configured. Check Settings > Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as {
        monthKey?: string;
        currency?: string;
        budgetAmount?: number;
        daysRemainingInMonth?: number;
        expenses?: Array<{
          title?: string;
          amount?: number;
          category?: string;
          necessity?: string;
          expenseDate?: string;
          notes?: string;
        }>;
      };

      const monthKey = sanitizeString(body.monthKey, 7) || new Date().toISOString().slice(0, 7);
      const currency = sanitizeString(body.currency, 6) || 'USD';
      const budgetAmount =
        typeof body.budgetAmount === 'number' && Number.isFinite(body.budgetAmount)
          ? Math.max(0, body.budgetAmount)
          : 0;
      const daysRemainingInMonth =
        typeof body.daysRemainingInMonth === 'number' && Number.isFinite(body.daysRemainingInMonth)
          ? Math.max(1, Math.min(31, Math.round(body.daysRemainingInMonth)))
          : 15;

      const rawExpenses = Array.isArray(body.expenses) ? body.expenses.slice(0, 150) : [];
      const expenses = rawExpenses
        .filter((e) => e && typeof e === 'object')
        .map((e) => ({
          title: sanitizeString(e.title, 120),
          amount: typeof e.amount === 'number' && Number.isFinite(e.amount) ? Math.max(0, e.amount) : 0,
          category: sanitizeString(e.category, 40) || 'Other',
          necessity: e.necessity === 'essential' ? 'essential' : 'discretionary',
          expenseDate: sanitizeString(e.expenseDate, 10),
          notes: sanitizeString(e.notes, 160),
        }))
        .filter((e) => e.title && e.amount > 0);

      if (expenses.length === 0) {
        res.status(400).json({ error: 'Log at least one expense this month before asking for AI insights.' });
        return;
      }

      const totalSpent = Math.round(expenses.reduce((s, e) => s + e.amount, 0) * 100) / 100;
      const remaining = Math.round((budgetAmount - totalSpent) * 100) / 100;

      const prompt = [
        `Month: ${monthKey}`,
        `Currency: ${currency}`,
        `Monthly Budget: ${budgetAmount} ${currency}`,
        `Total Spent So Far: ${totalSpent} ${currency}`,
        `Remaining Balance: ${remaining} ${currency}`,
        `Days Remaining in Month: ${daysRemainingInMonth}`,
        '',
        'Expense Entries:',
        JSON.stringify(expenses, null, 2),
        '',
        'Instructions:',
        '- Identify concrete expenses from the list above that could be avoided, reduced, cancelled, or swapped for cheaper options (focus on discretionary items, frequent small leaks, duplicate categories, or oversized non-essentials).',
        '- Calculate realistic avoidableTotalEstimate (never exceeding total discretionary spending unless clearly justified) and safeDailySpend based on remaining balance divided by daysRemainingInMonth (0 if already over budget).',
        '- Give 3 to 5 crisp, encouraging, judgment-free money management steps tailored to these exact numbers and currency.',
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: FAST_TEXT_MODEL,
        system_instruction:
          'You are a practical, calm, non-judgmental personal finance coach. Spot avoidable spending patterns, recurring leaks, and smart savings opportunities from real expense entries. Always return valid JSON matching the schema.',
        input: prompt,
        store: false,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: EXPENSE_ADVICE_RESPONSE_SCHEMA,
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({ error: 'Could not generate spending insights. Please try again.' });
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawOutput);
      } catch {
        res.status(502).json({ error: 'Could not parse spending insights. Please try again.' });
        return;
      }

      res.json(parsed);
    } catch (error) {
      console.error('AI expense advice error:', error);
      const message = error instanceof Error ? error.message : 'Unexpected error analyzing expenses.';
      const status =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
            ? 403
            : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'AI request quota reached. Please wait a moment or check Settings > Secrets.'
            : status === 403
              ? 'Please check your Gemini API key in Settings > Secrets.'
              : `Unable to analyze expenses right now: ${message}`,
      });
    }
  });

  // --- YouTube Playlist / Video Auto-Unlock Syllabus + Roadmap ---
  const ALLOWED_YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);

  function normalizeSafeYouTubeUrl(rawUrl: string): URL | null {
    try {
      const parsed = new URL(rawUrl.trim());
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
      if (!ALLOWED_YT_HOSTS.has(parsed.hostname.toLowerCase())) return null;
      parsed.protocol = 'https:';
      return parsed;
    } catch {
      return null;
    }
  }

  function extractPlaylistId(parsed: URL): string | null {
    const listParam = parsed.searchParams.get('list');
    if (listParam && /^[a-zA-Z0-9_\-]{6,64}$/.test(listParam)) {
      return listParam;
    }
    return null;
  }

  function formatDurationLabel(seconds: number): string {
    const safe = Math.max(0, Math.round(seconds));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  interface ScrapedYouTubeInfo {
    title: string;
    author: string;
    videos: Array<{ title: string; durationSeconds: number }>;
  }

  function collectPlaylistVideos(node: unknown, out: Array<{ title: string; durationSeconds: number }>, seen: Set<string>) {
    if (!node || typeof node !== 'object' || out.length >= 120) return;
    if (Array.isArray(node)) {
      for (const item of node) collectPlaylistVideos(item, out, seen);
      return;
    }
    const obj = node as Record<string, unknown>;
    const pvr = obj.playlistVideoRenderer as Record<string, unknown> | undefined;
    if (pvr) {
      const titleObj = pvr.title as { runs?: Array<{ text?: string }>; simpleText?: string } | undefined;
      const vidTitle =
        titleObj?.simpleText ||
        titleObj?.runs?.map((r) => r.text || '').join('') ||
        '';
      const cleaned = vidTitle.trim();
      const lenRaw = Number(pvr.lengthSeconds || 0);
      const lenText =
        (pvr.lengthText as { simpleText?: string } | undefined)?.simpleText || '';
      let durationSeconds = Number.isFinite(lenRaw) && lenRaw > 0 ? lenRaw : 0;
      if (!durationSeconds && /^\d+:\d{2}(:\d{2})?$/.test(lenText)) {
        const parts = lenText.split(':').map(Number);
        durationSeconds =
          parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
      }
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        out.push({ title: cleaned, durationSeconds });
      }
      return;
    }
    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        collectPlaylistVideos(val, out, seen);
        if (out.length >= 120) return;
      }
    }
  }

  async function tryFetchYouTubePlaylistInfo(safeUrl: URL): Promise<ScrapedYouTubeInfo> {
    const result: ScrapedYouTubeInfo = { title: '', author: '', videos: [] };
    const playlistId = extractPlaylistId(safeUrl);
    const targetUrl = playlistId
      ? `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`
      : safeUrl.toString();

    // Run oEmbed and public playlist/watch HTML fetch in parallel for low latency
    const [oembedOutcome, pageOutcome] = await Promise.allSettled([
      fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(targetUrl)}&format=json`,
        {
          signal: AbortSignal.timeout(3500),
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; DaybookBot/1.0)' },
        }
      ),
      fetch(targetUrl, {
        signal: AbortSignal.timeout(4500),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      }),
    ]);

    if (oembedOutcome.status === 'fulfilled' && oembedOutcome.value.ok) {
      try {
        const meta = (await oembedOutcome.value.json()) as { title?: string; author_name?: string };
        if (meta.title) result.title = meta.title.trim();
        if (meta.author_name) result.author = meta.author_name.trim();
      } catch {
        // Ignore invalid oEmbed JSON
      }
    }

    if (pageOutcome.status === 'fulfilled' && pageOutcome.value.ok) {
      try {
        const html = (await pageOutcome.value.text()).slice(0, 3_000_000);
        if (!result.title) {
          const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
          if (titleMatch) {
            result.title = titleMatch[1].replace(/\s*-\s*YouTube\s*$/i, '').trim();
          }
        }
        const markerMatch = html.match(/var\s+ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s);
        if (markerMatch && markerMatch[1]) {
          const initialData = JSON.parse(markerMatch[1]) as unknown;
          const seen = new Set<string>();
          collectPlaylistVideos(initialData, result.videos, seen);
        }
      } catch {
        // ytInitialData JSON parse failed; fall back to AI
      }
    }

    return result;
  }

  const YOUTUBE_UNLOCK_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
      courseTitle: { type: 'string', description: 'Clean course or playlist title.' },
      totalLessons: { type: 'integer', description: 'Total number of lessons/videos.' },
      totalHours: { type: 'number', description: 'Total realistic study hours (rounded to nearest 0.5).' },
      rawSyllabus: {
        type: 'string',
        description: 'Clean newline-separated numbered list of videos/lessons/chapters with durations where known.',
      },
      summary: {
        type: 'string',
        description: 'Concise 1-2 sentence overview of the course and study plan.',
      },
      paceRecommendation: {
        type: 'string',
        description: 'Clear daily and weekly effort recommendation to finish cleanly.',
      },
      requiredDailyMinutes: { type: 'integer' },
      requiredWeeklyHours: { type: 'number' },
      isRealistic: { type: 'boolean' },
      adjustmentTip: { type: 'string' },
      dailyTargets: {
        type: 'array',
        description: 'Concrete day-by-day study targets for the next 7 to 14 study days starting from startDate.',
        items: COURSE_TARGET_ITEM_SCHEMA,
      },
      monthlyTargets: {
        type: 'array',
        items: COURSE_TARGET_ITEM_SCHEMA,
      },
      weeklyTargets: {
        type: 'array',
        items: COURSE_TARGET_ITEM_SCHEMA,
      },
    },
    required: [
      'courseTitle',
      'totalLessons',
      'totalHours',
      'rawSyllabus',
      'summary',
      'paceRecommendation',
      'requiredDailyMinutes',
      'requiredWeeklyHours',
      'isRealistic',
      'adjustmentTip',
      'dailyTargets',
      'monthlyTargets',
      'weeklyTargets',
    ],
  };

  app.post('/api/ai/youtube-extract', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'YouTube auto-unlock is unavailable because no Gemini API key is configured. Check Settings > Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as {
        url?: string;
        titleHint?: string;
        availableMinsPerDay?: number;
        studyDaysPerWeek?: number;
        startDate?: string;
      };

      const rawUrl = sanitizeString(body.url, 400);
      const safeUrl = normalizeSafeYouTubeUrl(rawUrl);
      if (!safeUrl) {
        res.status(400).json({
          error: 'Please paste a valid YouTube playlist or video link (https://www.youtube.com/... or https://youtu.be/...).',
        });
        return;
      }

      const titleHint = sanitizeString(body.titleHint, 160);
      const availableMinsPerDay =
        typeof body.availableMinsPerDay === 'number' && Number.isFinite(body.availableMinsPerDay)
          ? Math.max(15, Math.min(480, Math.round(body.availableMinsPerDay)))
          : 60;
      const studyDaysPerWeek =
        typeof body.studyDaysPerWeek === 'number' && Number.isFinite(body.studyDaysPerWeek)
          ? Math.max(1, Math.min(7, Math.round(body.studyDaysPerWeek)))
          : 5;
      const startDate = validateDate(sanitizeString(body.startDate, 10))
        ? sanitizeString(body.startDate, 10)
        : new Date().toISOString().slice(0, 10);

      const hoursPerWeek = Math.max(
        0.5,
        Math.round(((availableMinsPerDay * studyDaysPerWeek) / 60) * 10) / 10
      );

      // Step 1: Real YouTube playlist/video extraction
      const scraped = await tryFetchYouTubePlaylistInfo(safeUrl);
      let extractionMethod: 'playlist_live' | 'search_grounded' | 'ai_structured' = 'ai_structured';
      let extractionNote = '';
      let groundedNotes = '';

      if (scraped.videos.length >= 2) {
        extractionMethod = 'playlist_live';
        extractionNote = `Unlocked ${scraped.videos.length} real videos directly from the YouTube playlist.`;
      } else {
        // Step 2: Use Gemini google_search grounding to look up playlist/course syllabus
        try {
          const searchQuery = [
            `Look up this YouTube course or playlist and list its actual syllabus, modules, video titles, approximate lesson count, and total duration if publicly available:`,
            `URL: ${safeUrl.toString()}`,
            scraped.title ? `Known title: ${scraped.title}` : '',
            scraped.author ? `Channel/Author: ${scraped.author}` : '',
            titleHint ? `User hint: ${titleHint}` : '',
            `Return a clear factual list of topics/episodes and estimated total length.`,
          ]
            .filter(Boolean)
            .join('\n');

          const grounded = await ai.interactions.create({
            model: FAST_TEXT_MODEL,
            input: searchQuery,
            tools: [{ type: 'google_search' }],
            store: false,
            generation_config: { thinking_level: 'minimal' },
          });

          const groundedText = grounded.output_text?.trim() || '';
          if (groundedText.length > 40) {
            groundedNotes = groundedText.slice(0, 6000);
            extractionMethod = 'search_grounded';
            extractionNote = scraped.title
              ? `Found playlist "${scraped.title}" and unlocked its syllabus using web research.`
              : 'Unlocked the course syllabus and structure using live web research.';
          }
        } catch {
          // Proceed with structured inference below
        }
      }

      if (!extractionNote) {
        extractionNote = scraped.title
          ? `Built a structured syllabus for "${scraped.title}". Review or tweak anytime.`
          : 'Built a structured roadmap from the link context. Add a title hint for even higher accuracy.';
      }

      const scrapedTotalSeconds = scraped.videos.reduce((s, v) => s + v.durationSeconds, 0);
      const scrapedVideoLines = scraped.videos
        .map((v, idx) =>
          v.durationSeconds > 0
            ? `${idx + 1}. ${v.title} (${formatDurationLabel(v.durationSeconds)})`
            : `${idx + 1}. ${v.title}`
        )
        .join('\n')
        .slice(0, 7500);

      const prompt = [
        `YouTube URL: ${safeUrl.toString()}`,
        `Known Title: ${scraped.title || titleHint || 'Infer from context/URL'}`,
        scraped.author ? `Channel / Creator: ${scraped.author}` : '',
        `Start Date: ${startDate}`,
        `User Available Study Time: ${availableMinsPerDay} minutes/day, ${studyDaysPerWeek} days/week (${hoursPerWeek} hours/week).`,
        '',
        scraped.videos.length >= 2
          ? `EXTRACTED REAL PLAYLIST VIDEOS (${scraped.videos.length} videos, ${scrapedTotalSeconds > 0 ? `${Math.round((scrapedTotalSeconds / 3600) * 10) / 10} hours of video runtime` : 'durations vary'}):\n${scrapedVideoLines}`
          : '',
        groundedNotes ? `WEB RESEARCH SYLLABUS FINDINGS:\n${groundedNotes}` : '',
        '',
        'Instructions:',
        '- Set courseTitle to a crisp, clean name for this course/playlist.',
        '- Set rawSyllabus to a clean numbered list (one item per line, including durations when known) so the user never has to type it manually.',
        '- Compute totalLessons and totalHours accurately (when video runtime is known, include a gentle ~15% pause/notes buffer; round totalHours to nearest 0.5).',
        '- Divide the entire course into realistic dailyTargets (next 7 to 14 active study days starting from startDate, labeled like "Day 1 · Dec 28"), weeklyTargets (up to 16 weeks), and monthlyTargets (up to 6 months) calibrated to the user available study time.',
        '- Every daily, weekly, and monthly dailyEffort MUST give concrete daily targets (e.g., "45 min/day · 2 videos + quick notes").',
        '- Set isRealistic honestly.',
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: FAST_TEXT_MODEL,
        system_instruction:
          'You are an intelligent course syllabus extractor and study planner. Given a YouTube playlist URL, extracted video list, or web-researched syllabus notes, construct a clean syllabus, calculate accurate total duration, and break it into actionable weekly, monthly, and daily study targets. Always return valid JSON matching the schema.',
        input: prompt,
        store: false,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: YOUTUBE_UNLOCK_RESPONSE_SCHEMA,
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({ error: 'Could not unlock this playlist syllabus. Please try again.' });
        return;
      }

      let parsed: {
        courseTitle?: string;
        totalLessons?: number;
        totalHours?: number;
        rawSyllabus?: string;
        summary?: string;
        paceRecommendation?: string;
        requiredDailyMinutes?: number;
        requiredWeeklyHours?: number;
        isRealistic?: boolean;
        adjustmentTip?: string;
        dailyTargets?: unknown[];
        monthlyTargets?: unknown[];
        weeklyTargets?: unknown[];
      };
      try {
        parsed = JSON.parse(rawOutput);
      } catch {
        res.status(502).json({ error: 'Could not parse the unlocked syllabus. Please try again.' });
        return;
      }

      const totalLessons = Math.max(
        1,
        Math.min(500, Math.round(Number(parsed.totalLessons) || scraped.videos.length || 12))
      );
      const totalHours = Math.max(
        0.5,
        Math.min(1000, Math.round((Number(parsed.totalHours) || Math.max(2, totalLessons * 0.4)) * 2) / 2)
      );
      const weeksNeeded = Math.max(0.5, totalHours / Math.max(0.5, hoursPerWeek));
      const daysNeeded = Math.max(1, Math.ceil(weeksNeeded * 7));
      const startObj = new Date(`${startDate}T12:00:00`);
      startObj.setDate(startObj.getDate() + daysNeeded);
      const pad = (n: number) => String(n).padStart(2, '0');
      const targetCompletionDate = `${startObj.getFullYear()}-${pad(startObj.getMonth() + 1)}-${pad(startObj.getDate())}`;

      res.json({
        courseTitle:
          sanitizeString(parsed.courseTitle, 160) ||
          scraped.title ||
          titleHint ||
          'YouTube Course',
        sourceUrl: safeUrl.toString(),
        sourceType: 'youtube',
        rawSyllabus:
          (parsed.rawSyllabus || scrapedVideoLines || '').slice(0, 8000),
        totalLessons,
        totalHours,
        targetCompletionDate,
        hoursPerWeek,
        extractionMethod,
        extractionNote,
        plan: {
          summary: sanitizeString(parsed.summary, 600),
          paceRecommendation: sanitizeString(parsed.paceRecommendation, 400),
          requiredDailyMinutes: Math.max(
            10,
            Math.round(Number(parsed.requiredDailyMinutes) || availableMinsPerDay)
          ),
          requiredWeeklyHours: Math.max(
            0.5,
            Math.round((Number(parsed.requiredWeeklyHours) || hoursPerWeek) * 10) / 10
          ),
          isRealistic: Boolean(parsed.isRealistic ?? true),
          adjustmentTip: sanitizeString(parsed.adjustmentTip, 300),
          dailyTargets: Array.isArray(parsed.dailyTargets) ? parsed.dailyTargets : [],
          monthlyTargets: Array.isArray(parsed.monthlyTargets) ? parsed.monthlyTargets : [],
          weeklyTargets: Array.isArray(parsed.weeklyTargets) ? parsed.weeklyTargets : [],
        },
      });
    } catch (error) {
      console.error('AI YouTube extract error:', error);
      const message = error instanceof Error ? error.message : 'Unexpected error unlocking playlist.';
      const status =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
            ? 403
            : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'AI request quota reached. Please wait a moment or check Settings > Secrets.'
            : status === 403
              ? 'Please check your Gemini API key in Settings > Secrets.'
              : `Unable to unlock YouTube syllabus right now: ${message}`,
      });
    }
  });

  // --- Mixed YouTube + Web Study Material Links Extractor & Daily Target Distributor ---
  function isPrivateIpAddress(ip: string): boolean {
    const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
    const mappedV4 = clean.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    const addr = mappedV4 ? mappedV4[1] : clean;
    if (net.isIPv4(addr)) {
      const parts = addr.split('.').map(Number);
      const [a, b] = parts;
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
      if (a >= 224) return true;
      return false;
    }
    if (net.isIPv6(addr)) {
      if (addr === '::' || addr === '::1') return true;
      if (/^(fc|fd|fe8|fe9|fea|feb)/.test(addr)) return true;
      return false;
    }
    return true;
  }

  async function validateSafeExternalUrl(rawUrl: string): Promise<URL | null> {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      return null;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }
    if (net.isIP(host.replace(/^\[|\]$/g, ''))) {
      return isPrivateIpAddress(host) ? null : parsed;
    }
    try {
      const resolved = await dns.lookup(host, { all: true });
      if (!resolved.length) return null;
      for (const entry of resolved) {
        if (isPrivateIpAddress(entry.address)) return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function decodeBasicEntities(text: string): string {
    return text
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/&nbsp;/gi, ' ');
  }

  function classifyServerUrlKind(parsed: URL): 'youtube' | 'pdf' | 'doc' | 'web' {
    const host = parsed.hostname.toLowerCase();
    const pathLower = parsed.pathname.toLowerCase();
    if (ALLOWED_YT_HOSTS.has(host) || host === 'youtube-nocookie.com' || host === 'www.youtube-nocookie.com') {
      return 'youtube';
    }
    if (pathLower.endsWith('.pdf') || parsed.searchParams.get('format') === 'pdf') return 'pdf';
    if (
      host.includes('docs.google.com') ||
      host.includes('drive.google.com') ||
      host.includes('notion.so') ||
      host.includes('notion.site') ||
      host.includes('developer.mozilla.org') ||
      host.includes('github.com') ||
      pathLower.includes('/docs/') ||
      pathLower.includes('/documentation/') ||
      pathLower.includes('/wiki/')
    ) {
      return 'doc';
    }
    return 'web';
  }

  interface FetchedMaterialInfo {
    url: string;
    kind: 'youtube' | 'web' | 'pdf' | 'doc';
    title: string;
    summary: string;
    headings: string[];
    wordCount: number;
    playlistVideos: Array<{ title: string; durationSeconds: number }>;
  }

  async function fetchExternalMaterialInfo(rawUrl: string): Promise<FetchedMaterialInfo | null> {
    const safeUrl = await validateSafeExternalUrl(rawUrl);
    if (!safeUrl) return null;
    const kind = classifyServerUrlKind(safeUrl);

    const fallbackTitle = decodeURIComponent(
      safeUrl.pathname.split('/').filter(Boolean).pop() || safeUrl.hostname.replace(/^www\./, '')
    )
      .replace(/\.[a-z0-9]{2,5}$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim()
      .slice(0, 140) || safeUrl.hostname;

    if (kind === 'youtube') {
      const yt = await tryFetchYouTubePlaylistInfo(safeUrl);
      return {
        url: safeUrl.toString().slice(0, 500),
        kind: 'youtube',
        title: yt.title || fallbackTitle,
        summary: yt.author ? `YouTube by ${yt.author}` : 'YouTube video or playlist',
        headings: yt.videos.slice(0, 20).map((v) => v.title),
        wordCount: 0,
        playlistVideos: yt.videos,
      };
    }

    const base: FetchedMaterialInfo = {
      url: safeUrl.toString().slice(0, 500),
      kind,
      title: fallbackTitle,
      summary: '',
      headings: [],
      wordCount: 0,
      playlistVideos: [],
    };

    try {
      let currentUrl = safeUrl;
      let response: Response | null = null;
      for (let hop = 0; hop < 2; hop += 1) {
        const res = await fetch(currentUrl.toString(), {
          redirect: 'manual',
          signal: AbortSignal.timeout(4000),
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; DaybookStudyBot/1.0)',
            Accept: 'text/html,application/xhtml+xml,text/plain,application/pdf;q=0.5',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        if (res.status >= 300 && res.status < 400) {
          const loc = res.headers.get('location');
          if (!loc) break;
          const next = await validateSafeExternalUrl(new URL(loc, currentUrl).toString());
          if (!next) break;
          currentUrl = next;
          continue;
        }
        response = res;
        break;
      }

      if (!response || !response.ok) return base;
      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('application/pdf')) {
        base.kind = 'pdf';
        base.summary = 'PDF study document';
        return base;
      }
      if (!contentType.includes('text/html') && !contentType.includes('text/plain') && !contentType.includes('application/xhtml')) {
        return base;
      }

      const rawText = (await response.text()).slice(0, 450_000);
      if (contentType.includes('text/plain')) {
        const trimmed = rawText.replace(/\s+/g, ' ').trim();
        base.wordCount = trimmed ? trimmed.split(' ').length : 0;
        base.summary = trimmed.slice(0, 800);
        return base;
      }

      const titleMatch = rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      if (titleMatch?.[1]) {
        base.title = decodeBasicEntities(titleMatch[1].replace(/\s+/g, ' ').trim()).slice(0, 150) || base.title;
      }
      const descMatch =
        rawText.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{1,400})["']/i) ||
        rawText.match(/<meta[^>]+content=["']([^"']{1,400})["'][^>]+name=["']description["']/i) ||
        rawText.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']{1,400})["']/i);
      const description = descMatch?.[1] ? decodeBasicEntities(descMatch[1].trim()) : '';

      const headings: string[] = [];
      const hRegex = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
      let hMatch: RegExpExecArray | null;
      while ((hMatch = hRegex.exec(rawText)) && headings.length < 18) {
        const cleaned = decodeBasicEntities(hMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
        if (cleaned.length >= 3 && cleaned.length <= 140 && !headings.includes(cleaned)) {
          headings.push(cleaned);
        }
      }
      base.headings = headings;

      const bodyCleaned = decodeBasicEntities(
        rawText
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
          .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      );
      base.wordCount = bodyCleaned ? bodyCleaned.split(' ').length : 0;
      base.summary = [description, bodyCleaned.slice(0, 900)].filter(Boolean).join(' — ').slice(0, 1000);
      return base;
    } catch {
      return base;
    }
  }

  const MATERIALS_EXTRACT_RESPONSE_SCHEMA = {
    type: 'object',
    properties: {
      courseTitle: { type: 'string' },
      totalLessons: { type: 'integer' },
      totalHours: { type: 'number' },
      rawSyllabus: { type: 'string' },
      materials: {
        type: 'array',
        description: 'Clean titled list of the submitted study resource links with realistic estimated minutes.',
        items: {
          type: 'object',
          properties: {
            url: { type: 'string' },
            title: { type: 'string' },
            kind: { type: 'string', enum: ['youtube', 'web', 'pdf', 'doc'] },
            estimatedMinutes: { type: 'integer' },
          },
          required: ['url', 'title', 'kind', 'estimatedMinutes'],
        },
      },
      summary: { type: 'string' },
      paceRecommendation: { type: 'string' },
      requiredDailyMinutes: { type: 'integer' },
      requiredWeeklyHours: { type: 'number' },
      isRealistic: { type: 'boolean' },
      adjustmentTip: { type: 'string' },
      dailyTargets: { type: 'array', items: COURSE_TARGET_ITEM_SCHEMA },
      monthlyTargets: { type: 'array', items: COURSE_TARGET_ITEM_SCHEMA },
      weeklyTargets: { type: 'array', items: COURSE_TARGET_ITEM_SCHEMA },
    },
    required: [
      'courseTitle',
      'totalLessons',
      'totalHours',
      'rawSyllabus',
      'materials',
      'summary',
      'paceRecommendation',
      'requiredDailyMinutes',
      'requiredWeeklyHours',
      'isRealistic',
      'adjustmentTip',
      'dailyTargets',
      'monthlyTargets',
      'weeklyTargets',
    ],
  };

  app.post('/api/ai/materials-extract', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'Link breakdown is unavailable because no Gemini API key is configured. Check Settings > Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as {
        urls?: unknown;
        titleHint?: string;
        existingSyllabus?: string;
        availableMinsPerDay?: number;
        studyDaysPerWeek?: number;
        startDate?: string;
      };

      const rawUrls = Array.isArray(body.urls)
        ? body.urls
            .filter((u): u is string => typeof u === 'string')
            .map((u) => u.trim().slice(0, 500))
            .filter(Boolean)
        : [];
      const uniqueUrls = Array.from(new Set(rawUrls)).slice(0, 12);

      if (uniqueUrls.length === 0) {
        res.status(400).json({ error: 'Paste at least one YouTube, article, documentation, or PDF link.' });
        return;
      }

      const titleHint = sanitizeString(body.titleHint, 160);
      const existingSyllabus = sanitizeString(body.existingSyllabus, 4000);
      const availableMinsPerDay =
        typeof body.availableMinsPerDay === 'number' && Number.isFinite(body.availableMinsPerDay)
          ? Math.max(15, Math.min(480, Math.round(body.availableMinsPerDay)))
          : 60;
      const studyDaysPerWeek =
        typeof body.studyDaysPerWeek === 'number' && Number.isFinite(body.studyDaysPerWeek)
          ? Math.max(1, Math.min(7, Math.round(body.studyDaysPerWeek)))
          : 5;
      const startDate = validateDate(sanitizeString(body.startDate, 10))
        ? sanitizeString(body.startDate, 10)
        : new Date().toISOString().slice(0, 10);
      const hoursPerWeek = Math.max(
        0.5,
        Math.round(((availableMinsPerDay * studyDaysPerWeek) / 60) * 10) / 10
      );

      const fetchedResults = await Promise.all(uniqueUrls.map((u) => fetchExternalMaterialInfo(u)));
      const validMaterials = fetchedResults.filter((m): m is FetchedMaterialInfo => m !== null);

      if (validMaterials.length === 0) {
        res.status(400).json({
          error: 'No valid public http/https links were found. Private or local network URLs are not allowed.',
        });
        return;
      }

      const ytPlaylistCount = validMaterials.filter((m) => m.playlistVideos.length >= 2).length;
      const resourceSummaryLines = validMaterials.map((m, idx) => {
        const parts = [
          `${idx + 1}. [${m.kind.toUpperCase()}] ${m.title}`,
          `URL: ${m.url}`,
          m.wordCount > 0 ? `Approx words: ${m.wordCount}` : '',
          m.playlistVideos.length >= 2
            ? `Playlist videos (${m.playlistVideos.length}): ${m.playlistVideos
                .slice(0, 40)
                .map((v) =>
                  v.durationSeconds > 0
                    ? `${v.title} (${formatDurationLabel(v.durationSeconds)})`
                    : v.title
                )
                .join('; ')}`
            : m.headings.length > 0
              ? `Key sections: ${m.headings.slice(0, 10).join(' | ')}`
              : '',
          m.summary ? `Excerpt: ${m.summary.slice(0, 400)}` : '',
        ].filter(Boolean);
        return parts.join('\n');
      });

      const prompt = [
        titleHint ? `Course / Collection Title Hint: ${titleHint}` : '',
        `Start Date: ${startDate}`,
        `User Available Study Time: ${availableMinsPerDay} minutes/day, ${studyDaysPerWeek} days/week (${hoursPerWeek} hours/week).`,
        existingSyllabus ? `Existing Course Syllabus Context:\n${existingSyllabus}` : '',
        '',
        `STUDY MATERIAL LINKS (${validMaterials.length}):`,
        resourceSummaryLines.join('\n\n'),
        '',
        'Instructions:',
        '- Preserve EVERY provided URL accurately inside `materials` with a clean human-readable title, exact kind (youtube, web, pdf, doc), and realistic estimatedMinutes (10 to 300; for web articles use reading+notes pace ~150-200 words/min, for playlists sum video time with ~15% notes buffer capped at 480 per item).',
        '- Build a unified, ordered `rawSyllabus` covering all playlists, videos, web articles, docs, and PDFs (and any existing syllabus context if provided).',
        '- Distribute ALL of these materials realistically across `dailyTargets` (next 7 to 14 active study days starting from startDate, labeled "Day 1 · Dec 29", etc.), `weeklyTargets` (up to 16 weeks), and `monthlyTargets` (up to 6 months), matching the user available daily study minutes.',
        '- Include exact resource/section titles in each day’s `topics` so the learner knows exactly what to watch or read each day.',
        '- Set `isRealistic` honestly.',
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: FAST_TEXT_MODEL,
        system_instruction:
          'You are an intelligent study material organizer. Given YouTube links, web articles, documentation pages, and PDFs, extract their learning topics, estimate study duration, and distribute them fairly into concrete daily, weekly, and monthly study targets. Always return valid JSON matching the schema.',
        input: prompt,
        store: false,
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: MATERIALS_EXTRACT_RESPONSE_SCHEMA,
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({ error: 'Could not break down these links. Please try again.' });
        return;
      }

      const cleanedOutput = rawOutput
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(cleanedOutput) as Record<string, unknown>;
      } catch {
        res.status(502).json({ error: 'Could not parse the link breakdown. Please try again.' });
        return;
      }

      const validUrlMap = new Map(validMaterials.map((m) => [m.url, m]));
      const rawMats = Array.isArray(parsed.materials) ? parsed.materials : [];
      const seenMatUrls = new Set<string>();
      const materials = rawMats
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
        .map((m) => {
          const url = sanitizeString(m.url, 500);
          const source = validUrlMap.get(url);
          if (!source || seenMatUrls.has(url)) return null;
          seenMatUrls.add(url);
          const rawMins = Number(m.estimatedMinutes);
          const estimatedMinutes = Number.isFinite(rawMins)
            ? Math.max(5, Math.min(480, Math.round(rawMins)))
            : 30;
          return {
            title: sanitizeString(m.title, 160) || source.title,
            url: source.url,
            kind: source.kind,
            estimatedMinutes,
          };
        })
        .filter((m): m is NonNullable<typeof m> => m !== null);

      // Ensure every fetched valid URL appears even if AI omitted one
      for (const src of validMaterials) {
        if (!seenMatUrls.has(src.url)) {
          materials.push({
            title: src.title.slice(0, 160) || 'Study Resource',
            url: src.url,
            kind: src.kind,
            estimatedMinutes: src.kind === 'youtube' ? 35 : src.kind === 'pdf' ? 45 : 20,
          });
        }
      }

      const totalLessons = Math.max(
        1,
        Math.min(500, Math.round(Number(parsed.totalLessons) || materials.length))
      );
      const fallbackHours =
        Math.round((materials.reduce((s, m) => s + m.estimatedMinutes, 0) / 60) * 2) / 2;
      const totalHours = Math.max(
        0.5,
        Math.min(1000, Math.round((Number(parsed.totalHours) || Math.max(0.5, fallbackHours)) * 2) / 2)
      );
      const weeksNeeded = Math.max(0.5, totalHours / Math.max(0.5, hoursPerWeek));
      const daysNeeded = Math.max(1, Math.ceil(weeksNeeded * 7));
      const startObj = new Date(`${startDate}T12:00:00`);
      startObj.setDate(startObj.getDate() + daysNeeded);
      const pad = (n: number) => String(n).padStart(2, '0');
      const targetCompletionDate = `${startObj.getFullYear()}-${pad(startObj.getMonth() + 1)}-${pad(startObj.getDate())}`;

      const allYouTube = validMaterials.every((m) => m.kind === 'youtube');

      res.json({
        courseTitle:
          sanitizeString(parsed.courseTitle, 160) ||
          titleHint ||
          validMaterials[0]?.title ||
          'Study Plan',
        sourceUrl: validMaterials[0].url,
        sourceType: allYouTube ? 'youtube' : 'syllabus',
        rawSyllabus: sanitizeString(parsed.rawSyllabus, 8000),
        totalLessons,
        totalHours,
        targetCompletionDate,
        hoursPerWeek,
        extractionMethod: ytPlaylistCount > 0 ? 'playlist_live' : 'ai_structured',
        extractionNote: `Organized ${materials.length} ${materials.length === 1 ? 'link' : 'links'} (${validMaterials.filter((m) => m.kind === 'youtube').length} video, ${validMaterials.filter((m) => m.kind !== 'youtube').length} web/reading) into daily targets.`,
        materials,
        plan: {
          summary: sanitizeString(parsed.summary, 600),
          paceRecommendation: sanitizeString(parsed.paceRecommendation, 400),
          requiredDailyMinutes: Math.max(
            10,
            Math.round(Number(parsed.requiredDailyMinutes) || availableMinsPerDay)
          ),
          requiredWeeklyHours: Math.max(
            0.5,
            Math.round((Number(parsed.requiredWeeklyHours) || hoursPerWeek) * 10) / 10
          ),
          isRealistic: Boolean(parsed.isRealistic ?? true),
          adjustmentTip: sanitizeString(parsed.adjustmentTip, 300),
          dailyTargets: Array.isArray(parsed.dailyTargets) ? parsed.dailyTargets : [],
          monthlyTargets: Array.isArray(parsed.monthlyTargets) ? parsed.monthlyTargets : [],
          weeklyTargets: Array.isArray(parsed.weeklyTargets) ? parsed.weeklyTargets : [],
        },
      });
    } catch (error) {
      console.error('AI materials extract error:', error);
      const message = error instanceof Error ? error.message : 'Unexpected error breaking down links.';
      res.status(500).json({ error: `Unable to distribute study links right now: ${message}` });
    }
  });

  const httpServer = http.createServer(app);

  if (!isProduction) {
    const disableHmr =
      process.env.DISABLE_HMR === 'true' ||
      Boolean(process.env.K_SERVICE) ||
      Boolean(process.env.APP_URL?.includes('.run.app'));
    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url) {
  return url;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          } else if (path.basename(filePath) === 'sw.js') {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Daybook server listening on http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
