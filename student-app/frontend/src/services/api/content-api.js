import { createApiClient } from './client.js';
import { mockAdapter } from './mock-adapter.js';

const api = createApiClient({ adapter: mockAdapter });

function queryString(values) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) {
      query.set(key, String(value));
    }
  }
  const serialized = query.toString();
  return serialized ? `?${serialized}` : '';
}

export const contentApi = Object.freeze({
  getBoards: () => api.get('/api/v1/content/boards'),
  getClasses: (boardId) => api.get(
    `/api/v1/content/classes${queryString({ boardId })}`,
  ),
  getSubjects: ({ boardId, classLevel }) => api.get(
    `/api/v1/content/subjects${queryString({ boardId, classLevel })}`,
  ),
  getChapters: ({ boardId, classLevel, subjectId }) => api.get(
    `/api/v1/content/chapters${queryString({ boardId, classLevel, subjectId })}`,
  ),
  getConcepts: (chapterId) => api.get(
    `/api/v1/content/concepts${queryString({ chapterId })}`,
  ),
  getLesson: (conceptId, languageId) => api.get(
    `/api/v1/content/lessons/${encodeURIComponent(conceptId)}${queryString({ languageId })}`,
  ),
  getPublishedContent: ({ boardId, classLevel, subjectId }) => api.get(
    `/api/v1/content/published${queryString({ boardId, classLevel, subjectId })}`,
  ),
});
