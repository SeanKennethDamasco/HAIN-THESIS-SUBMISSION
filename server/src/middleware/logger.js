import morgan from "morgan";
import chalk from "chalk";

// Custom tokens
morgan.token("statusColor", function (req, res) {
  const status = res.statusCode;

  if (status >= 500) return chalk.red(status);
  if (status >= 400) return chalk.yellow(status);
  if (status >= 300) return chalk.cyan(status);
  if (status >= 200) return chalk.green(status);
  return status;
});

morgan.token("methodColor", function (req) {
  return chalk.magenta(req.method);
});

morgan.token("urlColor", function (req) {
  return chalk.blue(req.originalUrl);
});

// Format: METHOD URL STATUS - TIME ms
const format = ":methodColor :urlColor :statusColor :response-time ms";

export const logger = morgan(format);
