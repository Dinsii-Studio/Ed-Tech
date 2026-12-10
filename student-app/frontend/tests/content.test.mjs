import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../src/services/api/client.js';
import { contentApi } from '../src/services/api/content-api.js';
import { contentData } from '../src/features/learn/content-data.js';

test('content catalog provides boards, classes 5 through 10, and only published subject offerings', async () => {
  assert.deepEqual((await contentApi.getBoards()).map(({ id }) => id), [
    'cbse',
    'icse',
    'state-board',
  ]);
  assert.deepEqual((await contentApi.getClasses('cbse')).map(({ level }) => level), [
    5, 6, 7, 8, 9, 10,
  ]);
  assert.deepEqual(await contentApi.getSubjects({ boardId: 'cbse', classLevel: 8 }), [
    { id: 'mathematics', name: 'Mathematics' },
  ]);
  assert.deepEqual(await contentApi.getSubjects({ boardId: 'icse', classLevel: 8 }), []);
});

test('CBSE Class 8 Mathematics navigation returns the ten published sample concepts', async () => {
  const chapters = await contentApi.getChapters({
    boardId: 'cbse',
    classLevel: 8,
    subjectId: 'mathematics',
  });
  assert.equal(chapters.length, 10);
  assert.equal(chapters[0].id, 'rational-numbers');

  const concepts = await contentApi.getConcepts(chapters[0].id);
  assert.equal(concepts.length, 1);
  assert.equal(concepts[0].id, 'rational-numbers');
  assert.equal(concepts[0].published, true);
  assert.equal(concepts[0].reviewStatus, 'sample-pending-academic-review');
});

test('each sample concept is shareable independently of its chapter relationship', () => {
  const publishedConcepts = contentData.concepts.filter((concept) => concept.published);
  assert.equal(publishedConcepts.length, 10);
  for (const concept of publishedConcepts) {
    assert.equal('chapterId' in concept, false);
    assert.equal(concept.keyPoints.length, 3);
    assert.equal(concept.questions.length, 8);
    assert.deepEqual(['easy', 'medium', 'hard'].map((difficulty) => (
      concept.questions.filter((question) => question.difficulty === difficulty).length
    )), [3, 3, 2]);
    assert.equal(concept.reviewStatus, 'sample-pending-academic-review');
    assert.ok(contentData.videoLessons.some((lesson) => (
      lesson.conceptId === concept.id
      && lesson.reviewStatus === 'sample-pending-academic-review'
      && lesson.durationSeconds === 180
    )));
    assert.deepEqual(
      contentData.translations
        .filter((translation) => translation.conceptId === concept.id)
        .map(({ languageId, status }) => [languageId, status]),
      [['en', 'available'], ['hi', 'pending']],
    );
  }
  assert.equal(contentData.chapterConcepts.length, 10);
  assert.ok(contentData.chapterConcepts.every((relation) => (
    !('boardId' in relation)
    && !('boardId' in contentData.concepts.find((concept) => concept.id === relation.conceptId))
  )));
});

test('lesson details provide a video placeholder, three key points, eight Q&A items, and language status', async () => {
  const lesson = await contentApi.getLesson('rational-numbers');
  assert.equal(lesson.concept.lessonTitle, 'Rational numbers');
  assert.equal(lesson.videoLesson.status, 'placeholder');
  assert.match(lesson.videoLesson.reference, /^sample-video:\/\//);
  assert.equal(lesson.keyPoints.length, 3);
  assert.equal(lesson.questions.length, 8);
  assert.deepEqual(lesson.languages.map(({ id, translationStatus }) => [id, translationStatus]), [
    ['en', 'available'],
    ['hi', 'pending'],
  ]);
  assert.equal(lesson.reviewStatus, 'sample-pending-academic-review');
});

test('published-content response includes ten concepts and never exposes drafts', async () => {
  const result = await contentApi.getPublishedContent({
    boardId: 'cbse',
    classLevel: 8,
    subjectId: 'mathematics',
  });
  const concepts = result.chapters.flatMap((chapter) => chapter.concepts);
  assert.equal(concepts.length, 10);
  assert.equal(concepts.reduce((count, item) => count + item.lesson.questions.length, 0), 80);
  assert.equal(concepts.some(({ id }) => id === 'unpublished-content-preview'), false);
  assert.equal(result.reviewNotice, 'Sample content — pending academic review.');
  assert.equal(contentData.concepts.find(({ id }) => id === 'unpublished-content-preview').published, false);
});

test('published-content endpoint rejects a curriculum without a published offering', async () => {
  await assert.rejects(contentApi.getPublishedContent({
    boardId: 'icse',
    classLevel: 8,
    subjectId: 'mathematics',
  }), {
    name: 'ApiError',
    status: 404,
    code: 'CONTENT_NOT_FOUND',
  });
  await assert.rejects(contentApi.getClasses('unknown-board'), {
    name: 'ApiError',
    status: 404,
    code: 'CONTENT_NOT_FOUND',
  });
});

test('missing chapters, lessons, and pending translations fail explicitly', async () => {
  await assert.rejects(contentApi.getConcepts('missing-chapter'), {
    name: 'ApiError',
    status: 404,
    code: 'CONTENT_NOT_FOUND',
  });
  await assert.rejects(contentApi.getLesson('missing-concept'), {
    name: 'ApiError',
    status: 404,
    code: 'CONTENT_NOT_FOUND',
  });
  await assert.rejects(contentApi.getLesson('unpublished-content-preview'), {
    name: 'ApiError',
    status: 404,
    code: 'CONTENT_NOT_FOUND',
  });
  await assert.rejects(contentApi.getLesson('rational-numbers', 'hi'), {
    name: 'ApiError',
    status: 404,
    code: 'CONTENT_NOT_FOUND',
  });
});

test('content query validation rejects out-of-range classes and unsupported fields', async () => {
  await assert.rejects(contentApi.getSubjects({ boardId: 'cbse', classLevel: 11 }), (error) => (
    error instanceof ApiError
      && error.status === 400
      && error.code === 'INVALID_FIELD'
  ));
});
