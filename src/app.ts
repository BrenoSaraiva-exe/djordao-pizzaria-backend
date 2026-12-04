import Fastify from "fastify";

import ingredientRoutes from "./routes/ingredients.routes.js";
import pizzaRoutes from "./routes/pizza.routes.js";
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from "@fastify/type-provider-zod";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import type { FastifySchemaValidationError } from "fastify";
import { ApiError } from "./errors/api-error.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getValidationContext(error: unknown) {
  if (!isRecord(error) || typeof error.validationContext !== "string") {
    return "request";
  }

  switch (error.validationContext) {
    case "body":
      return "body";
    case "params":
      return "params";
    case "querystring":
      return "query";
    case "headers":
      return "headers";
    default:
      return "request";
  }
}

function formatValidationDetails(errors: FastifySchemaValidationError[]) {
  return errors.map(({ instancePath, message }) => ({
    field: instancePath.replace(/^\//, "").replaceAll("/", ".") || "request",
    message: message ?? "Invalid value",
  }));
}

function getHttpErrorName(statusCode: number) {
  switch (statusCode) {
    case 400:
      return "Bad Request";
    case 401:
      return "Unauthorized";
    case 403:
      return "Forbidden";
    case 404:
      return "Not Found";
    case 405:
      return "Method Not Allowed";
    case 409:
      return "Conflict";
    case 413:
      return "Payload Too Large";
    case 415:
      return "Unsupported Media Type";
    case 422:
      return "Unprocessable Entity";
    case 429:
      return "Too Many Requests";
    default:
      return "Client Error";
  }
}

function getDatabaseError(error: unknown) {
  if (!isRecord(error) || typeof error.code !== "string") {
    return undefined;
  }

  if (error.code === "23505") {
    return new ApiError(
      409,
      "RESOURCE_CONFLICT",
      "The requested resource conflicts with existing data",
    );
  }

  if (error.code === "23503") {
    return new ApiError(
      409,
      "REFERENCE_CONFLICT",
      "The operation conflicts with related data",
    );
  }

  return undefined;
}

export const app = Fastify({
  logger: true,
});

app.setValidatorCompiler(validatorCompiler);
app.setSerializerCompiler(serializerCompiler);

app.setErrorHandler((error, request, reply) => {
  if (hasZodFastifySchemaValidationErrors(error)) {
    const context = getValidationContext(error);
    return reply.status(400).send({
      statusCode: 400,
      error: "Bad Request",
      code: "VALIDATION_ERROR",
      message: `Request ${context} validation failed`,
      details: formatValidationDetails(error.validation),
    });
  }

  const apiError = error instanceof ApiError ? error : getDatabaseError(error);
  if (apiError) {
    return reply.status(apiError.statusCode).send({
      statusCode: apiError.statusCode,
      error: getHttpErrorName(apiError.statusCode),
      code: apiError.code,
      message: apiError.message,
      ...(apiError.details === undefined ? {} : { details: apiError.details }),
    });
  }

  const statusCode =
    isRecord(error) && typeof error.statusCode === "number"
      ? error.statusCode
      : 500;

  if (statusCode >= 400 && statusCode < 500) {
    return reply.status(statusCode).send({
      statusCode,
      error: getHttpErrorName(statusCode),
      code:
        isRecord(error) && typeof error.code === "string"
          ? error.code
          : "BAD_REQUEST",
      message: error instanceof Error ? error.message : "Bad request",
    });
  }

  request.log.error(error);
  return reply.status(500).send({
    statusCode: 500,
    error: "Internal Server Error",
    code: "INTERNAL_SERVER_ERROR",
    message: "An unexpected error occurred",
  });
});

app.setNotFoundHandler((request, reply) =>
  reply.status(404).send({
    statusCode: 404,
    error: "Not Found",
    code: "ROUTE_NOT_FOUND",
    message: `Route ${request.method} ${request.url} not found`,
  }),
);

app.register(swagger, {
  openapi: {
    info: {
      title: "Djordão Pizzaria API",
      description: "API para gerenciamento da Pizzaria Dom Jordão",
      version: "1.0.0",
    },
    tags: [
      {
        name: "Pizzas",
        description: "Rotas para gerenciamento de pizzas",
      },
    ],
  },
  transform: jsonSchemaTransform,
});
app.register(swaggerUi, {
  routePrefix: "/docs",
});

app.register(pizzaRoutes);
app.register(ingredientRoutes);
