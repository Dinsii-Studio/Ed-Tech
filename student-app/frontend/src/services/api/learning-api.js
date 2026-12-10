import { createApiClient } from './client.js';
import { mockAdapter } from './mock-adapter.js';

const api = createApiClient({ adapter: mockAdapter });

export const learningApi = Object.freeze({
  getQuizOptions: (conceptId) => api.get(
    `/api/v1/learning/concepts/${encodeURIComponent(conceptId)}/quiz-options`,
  ),
  startQuiz: ({ conceptId, difficulty }) => api.post('/api/v1/learning/quizzes', {
    conceptId,
    difficulty,
  }),
  checkQuizAnswer: (attemptId, { questionId, answer }) => api.post(
    `/api/v1/learning/quizzes/${encodeURIComponent(attemptId)}/answers`,
    { questionId, answer },
  ),
  submitQuiz: (attemptId, answers) => api.post(
    `/api/v1/learning/quizzes/${encodeURIComponent(attemptId)}/submit`,
    { answers },
  ),
  recordVideoProgress: ({ conceptId, positionSeconds, event }) => api.post(
    '/api/v1/learning/activities/video-progress',
    { conceptId, positionSeconds, event },
  ),
  getConceptProgress: (conceptId) => api.get(
    `/api/v1/learning/concepts/${encodeURIComponent(conceptId)}/progress`,
  ),
  getActivities: (conceptId) => api.get(
    `/api/v1/learning/activities?conceptId=${encodeURIComponent(conceptId)}`,
  ),
});
