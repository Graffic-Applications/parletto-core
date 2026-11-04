# PCORE-291: Organization Settings → Audit log → "Download CSV", the owner's
# copy of the audit log with the page's filters (kind, actor_id; PCORE-289;
# from and to Dates, whole days in UTC; PCORE-311) applied. Newest first, at
# most MAX_ROWS rows.
#
# Columns hold the raw action key, not the sentence the page shows: the labels
# live in the page (describeAuditEvent). Events are read BATCH_SIZE at a time
# with the same cursor as "Load older", and each row is yielded as a String,
# so the log never sits in memory whole. Iterate it as a Rack body.
#
# The csv gem is not in the bundle, so cells are quoted here (RFC 4180). A
# cell a spreadsheet would read as a formula gets a leading apostrophe.
class AuditLogCsv
  include Enumerable

  BATCH_SIZE = 1_000
  MAX_ROWS = 50_000

  HEADER = %w[time actor_name actor_email action target_type target_id target_name metadata].freeze

  # UTF-8 byte order mark, so Excel reads the file as UTF-8
  BOM = "﻿".freeze

  # = + - @ start a formula in Excel, LibreOffice and Google Sheets; tab and
  # carriage return can too, after the spreadsheet trims them
  FORMULA_START = /\A[=+\-@\t\r]/

  def initialize(organization:, exported_by:, kind: nil, actor_id: nil, from: nil, to: nil)
    @organization = organization
    @exported_by = exported_by
    @kind = kind
    @actor_id = actor_id
    @from = from
    @to = to
  end

  def filename
    "audit-log-#{@organization.slug}-#{Date.current.strftime('%Y%m%d')}.csv"
  end

  # The download is itself an audit event (PCORE-303), recorded once the rows
  # have been read so it is not in its own file. The ensure also records a
  # download the client dropped, with the rows written until then. Rack runs
  # this after the action has returned, outside any request transaction.
  def each
    rows = 0
    yield BOM + self.class.row(HEADER)
    each_event do |event|
      yield self.class.row([
        event.created_at.utc.iso8601,
        event.actor_name,
        event.actor.email,
        event.action,
        event.target_type,
        event.target_id,
        event.target_name,
        JSON.generate(event.metadata)
      ])
      rows += 1
    end
  ensure
    record_export(rows)
  end

  # One CRLF-terminated line
  def self.row(values)
    values.map { |value| cell(value) }.join(",") + "\r\n"
  end

  def self.cell(value)
    text = value.to_s
    text = "'#{text}" if text.match?(FORMULA_START)
    text.match?(/[",\r\n]/) ? %("#{text.gsub('"', '""')}") : text
  end

  private

  # Only the filters that were set, and actor_id as a number, so nothing the
  # client typed is stored as text
  def record_export(rows)
    filters = {}
    filters[:kind] = @kind if @kind.present?
    filters[:actor_id] = @actor_id.to_i if @actor_id.present?
    filters[:from] = @from.iso8601 if @from
    filters[:to] = @to.iso8601 if @to
    AuditEvent.record!(organization: @organization, actor: @exported_by, action: "audit_log_exported",
      metadata: { format: "csv", rows: rows, filters: filters })
  end

  def each_event
    events = @organization.audit_events.filtered(kind: @kind, actor_id: @actor_id, from: @from, to: @to)
      .newest_first.includes(:actor, :target)
    remaining = MAX_ROWS
    batch = events.limit([ BATCH_SIZE, remaining ].min).to_a
    while batch.any?
      batch.each { |event| yield event }
      remaining -= batch.length
      break if remaining <= 0 || batch.length < BATCH_SIZE

      last = batch.last
      batch = events.before_cursor(created_at: last.created_at, id: last.id)
        .limit([ BATCH_SIZE, remaining ].min).to_a
    end
  end
end
