import Joi from 'joi';

const schema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(4000),
  CORS_ORIGIN: Joi.string().uri().default('http://localhost:3000'),
}).unknown();

export function loadConfig(env = process.env) {
  const { value, error } = schema.validate(env);
  // Name the bad setting only, so that its value never reaches the logs.
  if (error) throw new Error(`Invalid setting: ${error.details[0].path.join('.')}`);
  return { env: value.NODE_ENV, port: value.PORT, corsOrigin: value.CORS_ORIGIN };
}
