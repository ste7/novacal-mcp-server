import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { version } from "../package.json";
import { getAvailability } from "./handlers/availability";
import {
  createEventType,
  getEventType,
  getEventTypes,
} from "./handlers/event-types";
import {
  cancelEvent,
  createEvent,
  getEvents,
  rescheduleEvent,
} from "./handlers/events";
import { getSlots } from "./handlers/slots";
import { failedResult, okResult } from "./responses";
import type { Env, OAuthSessionProps } from "./types";

export function buildMcpServer(
  env: Env,
  apiKey: string,
  session: OAuthSessionProps,
) {
  const timezone = session.timezone ?? "UTC";

  const server = new McpServer(
    {
      name: "novacal-mcp",
      version,
    },
    {
      instructions: `Use these tools to inspect event types, availability, and events in Novacal. The authenticated Novacal account is ${session.name}${session.email ? ` (${session.email})` : ""}. The authenticated Novacal account timezone is ${timezone}. Unless the user explicitly asks for a different timezone, interpret relative dates and times in ${timezone}, pass ${timezone} as the timezone argument when a tool accepts timezone, and present availability and booking times in ${timezone}. Do not present UTC times unless the user asks for UTC. When selecting an event type for a booking, call novacal_get_event_types with scope="personal" unless the user explicitly asks for a team, shared, collective, or round-robin event type. For times to offer, book, or reschedule (for example "available times", "first free slot", "book me on Friday"), always call novacal_get_slots and use its exact start and end times. Use novacal_get_availability only for questions about free time, such as "when am I free", and never build bookable times from its ranges.`,
    },
  );

  server.registerTool(
    "novacal_get_event_types",
    {
      title: "Get Event Types",
      description:
        "Get event types available to the authenticated Novacal account. Use scope='personal' for the account owner's event types, scope='team' for team event types, or omit scope to return both. Required: none. Optional: scope ('personal' or 'team'; omit to return both).",
      inputSchema: z.object({
        scope: z
          .enum(["personal", "team"])
          .optional()
          .describe(
            "Optional ownership filter. Use personal unless the user explicitly asks for a team/shared event type.",
          ),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async (args) => {
      try {
        return okResult(await getEventTypes(env, apiKey, args));
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "novacal_get_event_type",
    {
      title: "Get Event Type",
      description:
        "Fetch a single event type by numeric ID. Required: id (positive integer event type ID).",
      inputSchema: z.object({
        id: z.number().int().positive(),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async (args) => {
      try {
        return okResult(await getEventType(env, apiKey, args));
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "novacal_create_event_type",
    {
      title: "Create Event Type",
      description:
        "Create a Novacal event type. Required: name (1-55 chars), slug (1-80 chars), type (one_on_one, group, round_robin, or collective), duration (minutes, 1-1440), hidden_from_profile (boolean), color (hex string like #RRGGBB). Optional: description (up to 5000 chars), max_group_size (2-10), redirect_enabled (boolean), redirect_url (URL), time_slot_interval (minutes, 5-120), buffer_time_before_event (minutes, 0-120), buffer_time_after_event (minutes, 0-120), min_scheduling_notice (0-43200), min_scheduling_notice_type ('minutes', 'hours', or 'days'), team_id (positive integer).",
      inputSchema: z.object({
        name: z.string().min(1).max(55),
        slug: z.string().min(1).max(80),
        type: z.enum(["one_on_one", "group", "round_robin", "collective"]),
        duration: z.number().int().min(1).max(1440),
        hidden_from_profile: z.boolean(),
        color: z.string().regex(/^#([A-Fa-f0-9]{6})$/),
        description: z.string().max(5000).optional(),
        max_group_size: z.number().int().min(2).max(10).optional(),
        redirect_enabled: z.boolean().optional(),
        redirect_url: z.string().url().optional(),
        time_slot_interval: z.number().int().min(5).max(120).optional(),
        buffer_time_before_event: z.number().int().min(0).max(120).optional(),
        buffer_time_after_event: z.number().int().min(0).max(120).optional(),
        min_scheduling_notice: z.number().int().min(0).max(43200).optional(),
        min_scheduling_notice_type: z
          .enum(["minutes", "hours", "days"])
          .optional(),
        team_id: z.number().int().positive().optional(),
      }),
      annotations: {
        idempotentHint: false,
      },
    },
    async (args) => {
      try {
        return okResult(await createEventType(env, apiKey, args));
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "novacal_get_availability",
    {
      title: "Get Availability",
      description:
        "Get free time ranges for an event type between two dates, for questions such as 'when am I free'. These ranges are not bookable times: never offer or book times computed from them. For times to offer or book, use novacal_get_slots. The date range is start-inclusive and end-exclusive. For one calendar day, set end to the next day, e.g. start=2026-05-29 and end=2026-05-30. Using the same date for start and end is an empty range. Returned availability is converted to the requested IANA timezone, or UTC when timezone is omitted. Required: event_type_id (positive integer), start (date, YYYY-MM-DD), end (date, YYYY-MM-DD). Optional: timezone (IANA name, e.g. Europe/Amsterdam; defaults to UTC).",
      inputSchema: z.object({
        event_type_id: z.number().int().positive(),
        start: z
          .string()
          .date()
          .describe("Inclusive start date in YYYY-MM-DD format."),
        end: z
          .string()
          .date()
          .describe(
            "Exclusive end date in YYYY-MM-DD format. For one day, use the next calendar day. Same start and end means an empty range.",
          ),
        timezone: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Optional IANA timezone for returned availability ranges, e.g. Europe/Amsterdam. Defaults to UTC.",
          ),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async (args) => {
      try {
        return okResult(await getAvailability(env, apiKey, args));
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "novacal_get_slots",
    {
      title: "Get Slots",
      description:
        "Get the bookable time slots for an event type between two dates. These are the same slots that the public booking page shows. Use this tool for questions such as 'available times' or 'first free slot', and before novacal_create_event or novacal_reschedule_event. Offer and book only these exact start and end times; do not compute your own. Slots are grouped by date and converted to the requested IANA timezone, or UTC when timezone is omitted. Both dates are inclusive: for one day, use the same date for start and end. The range can be at most 31 days. Required: event_type_id (positive integer), start (date, YYYY-MM-DD), end (date, YYYY-MM-DD). Optional: timezone (IANA name, e.g. Europe/Amsterdam; defaults to UTC), duration (minutes, only for event types that offer several durations).",
      inputSchema: z.object({
        event_type_id: z.number().int().positive(),
        start: z
          .string()
          .date()
          .describe("Inclusive start date in YYYY-MM-DD format."),
        end: z
          .string()
          .date()
          .describe(
            "Inclusive end date in YYYY-MM-DD format. For one day, use the same date as start.",
          ),
        timezone: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Optional IANA timezone for the dates and the returned slots, e.g. Europe/Amsterdam. Defaults to UTC.",
          ),
        duration: z
          .number()
          .int()
          .min(1)
          .max(1440)
          .optional()
          .describe(
            "Optional slot length in minutes, for event types that offer a choice of durations.",
          ),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async (args) => {
      try {
        return okResult(await getSlots(env, apiKey, args));
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "novacal_get_events",
    {
      title: "Get Events",
      description:
        "Get the authenticated account's booked events (meetings), sorted by start time. Results are paginated. Without start, the list begins with the oldest past events, so always pass start (and usually end) when the user asks about a period such as today, tomorrow, or next week. Example for one day in the account timezone: start=2026-05-29T00:00:00+02:00, end=2026-05-30T00:00:00+02:00. Required: none. Optional: start (ISO 8601 datetime; returns events that end at or after it), end (ISO 8601 datetime; returns events that end at or before it), status ('active' or 'canceled'), order_direction ('asc' or 'desc', default 'asc'), page (positive integer), per_page (1-100).",
      inputSchema: z.object({
        start: z
          .string()
          .datetime({ offset: true })
          .optional()
          .describe(
            "ISO 8601 datetime with offset. Returns events that end at or after this time. Use the start of the period, or now for upcoming events.",
          ),
        end: z
          .string()
          .datetime({ offset: true })
          .optional()
          .describe(
            "ISO 8601 datetime with offset. Returns events that end at or before this time. Use the end of the period.",
          ),
        status: z
          .enum(["active", "canceled"])
          .optional()
          .describe(
            "Use active to skip canceled events, canceled to list only canceled events. Omit for both.",
          ),
        order_direction: z
          .enum(["asc", "desc"])
          .optional()
          .describe(
            "Sort by start time. asc (default) = earliest first, desc = latest first.",
          ),
        page: z.number().int().min(1).optional(),
        per_page: z.number().int().min(1).max(100).optional(),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
      },
    },
    async (args) => {
      try {
        return okResult(await getEvents(env, apiKey, args));
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "novacal_create_event",
    {
      title: "Create Event",
      description:
        "Book a new event using the Novacal public API. Take start and end from a slot returned by novacal_get_slots. Required: event_type_id (positive integer), start (ISO 8601 datetime), end (ISO 8601 datetime), timezone (IANA name), time_format (12 or 24). Optional: location (object with id, a positive integer), form_field_answers (object mapping field IDs to answers).",
      inputSchema: z.object({
        event_type_id: z.number().int().positive(),
        start: z.string().datetime(),
        end: z.string().datetime(),
        timezone: z.string().min(1),
        time_format: z.union([z.literal(12), z.literal(24)]),
        location: z
          .object({
            id: z.number().int().positive(),
          })
          .optional(),
        form_field_answers: z.record(z.unknown()).optional(),
      }),
      annotations: {
        idempotentHint: false,
      },
    },
    async (args) => {
      try {
        return okResult(await createEvent(env, apiKey, args));
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "novacal_cancel_event",
    {
      title: "Cancel Event",
      description:
        "Cancel a future Novacal event by ID. The event must belong to the authenticated Novacal account and must not have already started or passed. Required: id (positive integer event ID). Optional: cancellation_reason (up to 255 chars).",
      inputSchema: z.object({
        id: z
          .number()
          .int()
          .positive()
          .describe("Numeric ID of the event to cancel."),
        cancellation_reason: z
          .string()
          .max(255)
          .optional()
          .describe(
            "Optional reason for canceling the event, up to 255 characters.",
          ),
      }),
      annotations: {
        destructiveHint: true,
      },
    },
    async (args) => {
      try {
        return okResult(await cancelEvent(env, apiKey, args));
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  server.registerTool(
    "novacal_reschedule_event",
    {
      title: "Reschedule Event",
      description:
        "Reschedule a future Novacal event by ID. The event must belong to the authenticated Novacal account, must not be canceled, and the new time must satisfy availability and scheduling notice rules. Take start and end from a slot returned by novacal_get_slots. Required: id (positive integer event ID), start (ISO 8601 datetime), end (ISO 8601 datetime, after start), timezone (IANA name), time_format (12 or 24). Optional: user_role ('host' or 'booker'; defaults to booker), form_field_answers (object).",
      inputSchema: z.object({
        id: z
          .number()
          .int()
          .positive()
          .describe("Numeric ID of the event to reschedule."),
        start: z
          .string()
          .datetime()
          .describe("New event start datetime in ISO 8601 format."),
        end: z
          .string()
          .datetime()
          .describe(
            "New event end datetime in ISO 8601 format. Must be after start.",
          ),
        timezone: z
          .string()
          .min(1)
          .describe(
            "IANA timezone for the reschedule request, e.g. Europe/Belgrade.",
          ),
        time_format: z
          .union([z.literal(12), z.literal(24)])
          .describe("Preferred display time format for the rescheduled event."),
        user_role: z
          .union([z.literal("host"), z.literal("booker")])
          .optional()
          .describe(
            "Optional role perspective for the update. Defaults to booker.",
          ),
        form_field_answers: z
          .record(z.unknown())
          .optional()
          .describe(
            "Optional updated answers for event form fields shown during reschedule.",
          ),
      }),
      annotations: {
        idempotentHint: false,
      },
    },
    async (args) => {
      try {
        return okResult(await rescheduleEvent(env, apiKey, args));
      } catch (error) {
        return failedResult(error);
      }
    },
  );

  return server;
}
