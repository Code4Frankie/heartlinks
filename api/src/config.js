import Joi from 'joi';

const needed = (s) => s.when('NODE_ENV', { is: 'production', then: Joi.required() });
const schema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(4000),
  CORS_ORIGIN: Joi.string().pattern(/^https?:\/\/[^,\s/]+(,\s*https?:\/\/[^,\s/]+)*$/).default('http://localhost:3000'),
  MONGODB_URI: needed(Joi.string()),
  JWT_SECRET: needed(Joi.string().min(32)).default('development-only-secret-change-me-0000'),
  // Without a Brevo key the site runs with email switched off: see emailOn below.
  BREVO_API_KEY: Joi.string().trim().allow(''),
  EMAIL_FROM: Joi.string().trim().allow('').when('BREVO_API_KEY', { is: Joi.string().trim().min(1).required(), then: Joi.string().trim().min(3).invalid('').required() }),
}).unknown();

export function loadConfig(env = process.env) {
  const { value, error } = schema.validate(env);
  // Name the bad setting only, so that its value never reaches the logs.
  if (error) throw new Error(`Invalid setting: ${error.details[0].path.join('.')}`);
  return {
    env: value.NODE_ENV, port: value.PORT, corsOrigin: value.CORS_ORIGIN.split(',').map((o) => o.trim()),
    mongoUri: value.MONGODB_URI, jwtSecret: value.JWT_SECRET,
    brevoKey: value.BREVO_API_KEY, emailFrom: value.EMAIL_FROM,
    // Off: new members go straight in and their address is marked as not confirmed.
    // On: they need an emailed code. With no database (local work) codes print in the terminal.
    emailOn: Boolean(value.BREVO_API_KEY) || !value.MONGODB_URI,
  };
}
