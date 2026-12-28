import type { Book, Chapter } from '../../types/rawi';
import { countWords } from '../text/direction';
import { db, saveImportedBook } from './database';

export const DEMO_BOOK_ID = 'book_rawi_intro_ar';

export async function seedDemoBookIfEmpty(): Promise<void> {
  const count = await db.books.count();
  if (count > 0) return;

  const now = Date.now();
  const chapters: Chapter[] = [
    {
      id: `${DEMO_BOOK_ID}_ch_0`,
      bookId: DEMO_BOOK_ID,
      index: 0,
      title: 'الفصل الأول: هدوء القراءة الأولى',
      paragraphs: [
        'القراءةُ الهادئة ليست سباقاً مع الصفحات، بل هي حوارٌ صامتٌ يمنح الفكرة حقّها في التنفّس. حين نخفّف الإيقاع قليلاً، تصبح الكلمات أكثر وضوحاً، وتستقرّ المعاني في الذاكرة دون عناء.',
        'في عالمٍ تمتلئ شاشاته بالضجيج، نحتاج إلى مساحةٍ بسيطةٍ لا تشتّت العين ولا تقطع تسلسل الفكر. لهذا صُمّم تطبيق راوي ليكون دفتراً هادئاً يرافقك في القراءة والاستماع معاً، وكلّ ما تضيفه يبقى محفوظاً داخل جهازك وحده.',
        'جرّب الآن النقر على أي جملةٍ في هذه الصفحة: يمكنك الاستماع من موضعها مباشرةً، أو حفظها كاقتباسٍ ملوّن مع ملاحظتك الخاصة، أو نسخها بلمسةٍ واحدة.',
      ],
    },
    {
      id: `${DEMO_BOOK_ID}_ch_1`,
      bookId: DEMO_BOOK_ID,
      index: 1,
      title: 'الفصل الثاني: حين يلتقي النص بالصوت',
      paragraphs: [
        'الإصغاء إلى الكتاب يفتح باباً مختلفاً للفهم؛ فالنبرةُ المتزنةُ والوقفاتُ الطبيعيةُ عند الفواصل والنقاط تعين الذهن على التقاط الإيقاع الخفيّ للجملة العربية.',
        'تتيح لك شاشة الاستماع متابعة السطر المقرُوء بوضوحٍ عبر تمييزٍ لطيف، مع حرية تعديل السرعة، واختيار نمط فواصل التنفّس بين الهادئ والطبيعي والسريع، وضبط مؤقّت النوم قبل إغماض العينين.',
        'Deep reading flourishes when interface noise steps aside. Whether you open an Arabic treatise or a bilingual essay, Rawi keeps text direction, spacing, and synchronized audio calm and effortless.',
      ],
    },
  ];

  const allText = chapters.flatMap((c) => c.paragraphs).join('\n');
  const book: Book = {
    id: DEMO_BOOK_ID,
    title: 'مقدمة في فن الإصغاء والقراءة',
    author: 'راوي · كتاب تعريفي',
    kind: 'text',
    language: 'mixed',
    dir: 'rtl',
    coverTint: '#115E59',
    chapterCount: chapters.length,
    wordCount: countWords(allText),
    totalChars: allText.length,
    createdAt: now,
    lastOpenedAt: now,
  };

  await saveImportedBook(book, chapters);
}
