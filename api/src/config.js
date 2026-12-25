import Joi from 'joi';

const needed = (s) => s.when('NODE_ENV', { is: 'production', then: Joi.required() });
const schema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(4000),
  CORS_ORIGIN: Joi.string().pattern(/^https?:\/\/[^,\s/]+(,\s*https?:\/\/[^,\s/]+)*$/).default('http://localhost:3000'),
  MONGODB_URI: needed(Joi.string()),
  JWT_SECRET: needed(Joi.string().min(32)).default('development-only-secret-change-me-0000'),
  RESEND_API_KEY: needed(Joi.string()),
  EMAIL_FROM: needed(Joi.string()),
  INVITE_CODES: needed(Joi.string()).default('DEV-INVITE'),
}).unknown();

export function loadConfig(env = process.env) {
  const { value, error } = schema.validate(env);
  // Name the bad setting only, so that its value never reaches the logs.
  if (error) throw new Error(`Invalid setting: ${error.details[0].path.join('.')}`);
  return {
    env: value.NODE_ENV, port: value.PORT, corsOrigin: value.CORS_ORIGIN.split(',').map((o) => o.trim()),
    mongoUri: value.MONGODB_URI, jwtSecret: value.JWT_SECRET,
    resendKey: value.RESEND_API_KEY, emailFrom: value.EMAIL_FROM,
    inviteCodes: value.INVITE_CODES.split(',').map((c) => c.trim()).filter(Boolean),
  };
}
