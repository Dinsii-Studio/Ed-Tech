import { handleLearningRequest } from '../_shared/learning-handler.js';
import { mockLearningService } from '../_shared/mock-learning-repository.js';

Deno.serve((request: Request) => handleLearningRequest(request, mockLearningService));
