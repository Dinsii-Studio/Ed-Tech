import { contentData } from './learning-content-data.js';
import { createLearningService } from './learning-service.js';

export function createMockLearningRepository() {
  const attempts = new Map();
  const videoProgress = new Map();
  const activities = [];
  let nextActivityId = 1;

  function getPublishedConcept(conceptId) {
    const concept = contentData.concepts.find((item) => item.id === conceptId && item.published);
    const hasPublishedChapter = contentData.chapterConcepts.some((relation) => (
      relation.conceptId === conceptId
      && relation.published
      && contentData.chapters.some((chapter) => (
        chapter.id === relation.chapterId && chapter.published
      ))
    ));
    return concept && hasPublishedChapter ? concept : null;
  }

  function getQuizQuestions(conceptId, difficulty) {
    const concept = getPublishedConcept(conceptId);
    if (!concept) {
      return [];
    }
    return concept.questions
      .filter((question) => question.difficulty === difficulty)
      .map((question) => ({
        id: question.id,
        prompt: question.question,
        answer: question.answer,
      }));
  }

  const repository = {
    getPublishedConcept,
    getPublishedVideoLesson(conceptId) {
      return contentData.videoLessons.find((item) => (
        item.conceptId === conceptId && item.published
      )) ?? null;
    },
    getQuizOptions(conceptId) {
      const concept = getPublishedConcept(conceptId);
      if (!concept) {
        return [];
      }
      return ['easy', 'medium', 'hard'].map((difficulty) => ({
        difficulty,
        questionCount: concept.questions.filter((question) => (
          question.difficulty === difficulty
        )).length,
      })).filter((option) => option.questionCount > 0);
    },
    getQuizQuestions,
    saveQuizAttempt(attempt) {
      attempts.set(attempt.id, { ...attempt });
    },
    getQuizAttempt(attemptId) {
      const attempt = attempts.get(attemptId);
      return attempt ? { ...attempt, questions: [...attempt.questions] } : null;
    },
    saveQuizResult(attemptId, result) {
      const attempt = attempts.get(attemptId);
      if (!attempt) {
        return;
      }
      attempt.status = 'submitted';
      attempt.result = {
        correctCount: result.correctCount,
        questionCount: result.questionCount,
        scorePercent: result.scorePercent,
        submittedAt: result.submittedAt,
      };
      activities.unshift({
        id: `mock-activity-${nextActivityId++}`,
        type: 'quiz-submitted',
        conceptId: attempt.conceptId,
        difficulty: attempt.difficulty,
        scorePercent: result.scorePercent,
        correctCount: result.correctCount,
        questionCount: result.questionCount,
        occurredAt: result.submittedAt,
      });
    },
    listQuizResults(conceptId) {
      return [...attempts.values()]
        .filter((attempt) => attempt.conceptId === conceptId && attempt.result)
        .map((attempt) => ({ ...attempt.result }));
    },
    recordVideoProgress(progress) {
      const previous = videoProgress.get(progress.conceptId);
      const watchedSeconds = Math.max(previous?.watchedSeconds ?? 0, progress.positionSeconds);
      const current = {
        conceptId: progress.conceptId,
        videoLessonId: progress.videoLessonId,
        positionSeconds: progress.positionSeconds,
        watchedSeconds,
        durationSeconds: progress.durationSeconds,
        progressPercent: Math.min(100, Math.round((watchedSeconds / progress.durationSeconds) * 100)),
        completed: Boolean(previous?.completed || progress.completed),
        updatedAt: progress.occurredAt,
      };
      videoProgress.set(progress.conceptId, current);
      activities.unshift({
        id: progress.activityId,
        type: progress.completed ? 'video-completed' : 'video-progress',
        conceptId: progress.conceptId,
        positionSeconds: progress.positionSeconds,
        progressPercent: current.progressPercent,
        occurredAt: progress.occurredAt,
      });
      if (activities.length > 200) {
        activities.length = 200;
      }
      return { ...current };
    },
    getVideoProgress(conceptId) {
      const progress = videoProgress.get(conceptId);
      return progress ? { ...progress } : null;
    },
    listActivities(conceptId) {
      return activities
        .filter((activity) => activity.conceptId === conceptId)
        .slice(0, 20)
        .map((activity) => ({ ...activity }));
    },
    reset() {
      attempts.clear();
      videoProgress.clear();
      activities.length = 0;
      nextActivityId = 1;
    },
  };
  return repository;
}

export const mockLearningRepository = createMockLearningRepository();
export const mockLearningService = createLearningService(mockLearningRepository);
export { createLearningService };
