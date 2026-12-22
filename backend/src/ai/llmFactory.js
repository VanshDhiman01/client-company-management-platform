import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { ChatOpenAI } from '@langchain/openai';

/**
 * Create a LangChain chat model from configured environment variables,
 * or return null when no provider API key is set.
 */
export function createChatModel() {
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (geminiKey) {
    return new ChatGoogleGenerativeAI({
      apiKey: geminiKey,
      model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
      temperature: 0.2
    });
  }

  if (process.env.OPENAI_API_KEY) {
    return new ChatOpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      temperature: 0.2
    });
  }

  if (process.env.GROQ_API_KEY) {
    return new ChatOpenAI({
      apiKey: process.env.GROQ_API_KEY,
      model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
      temperature: 0.2,
      configuration: {
        baseURL: 'https://api.groq.com/openai/v1'
      }
    });
  }

  return null;
}
