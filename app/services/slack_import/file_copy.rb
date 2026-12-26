require "net/http"

class SlackImport
  # Copies the files uploaded to Slack into Parletto, when the operator asks
  # for it (SLACK_IMPORT_FILES=1). The export holds only links to them:
  # url_private_download, else url_private, on files.slack.com. Some exports
  # carry a token in the link (?t=...); for the others, a Slack token with
  # files:read (SLACK_TOKEN) is sent as a Bearer header, to Slack hosts only.
  # Neither a link nor the token is ever logged or printed: an error names
  # only its REASONS.
  #
  # Each file is streamed to a temporary file, never held in memory, with
  # bounded timeouts, and stopped once it passes the upload size limit. It is
  # then stored as the composer stores an upload (OrganizationFileUpload, with
  # kind :slack_import for the host's UploadPolicy), and its blob remembers
  # the Slack file id (SLACK_ID_KEY), so a re-run never copies it twice.
  # SlackImport calls it outside its write transactions.
  class FileCopy
    # Why a file was not copied, as the message line and the summary say it
    REASONS = {
      no_link: "no download link",
      too_large: "too large",
      refused: "refused by the upload policy",
      no_access: "no access",
      not_found: "not found",
      timed_out: "timed out",
      failed: "download failed"
    }.freeze
    SLACK_ID_KEY = "slack_file_id".freeze
    MAX_REDIRECTS = 3
    OPEN_TIMEOUT = 10
    READ_TIMEOUT = 30
    # The most one file may take, however steadily it trickles in
    TOTAL_TIMEOUT = 300
    # The Bearer token goes to these hosts only, redirects included
    SLACK_HOST = /(\A|\.)slack\.com\z/i

    class Failed < StandardError
      attr_reader :reason

      def initialize(reason)
        @reason = reason
        super(REASONS.fetch(reason))
      end
    end

    def self.token
      ENV["SLACK_TOKEN"].presence
    end

    # +connection_factory+ (uri -> a Net::HTTP to start) is for tests
    def initialize(organization:, token: self.class.token, max_bytes: ApplicationConstants::MAX_FILE_SIZE,
                   connection_factory: nil, clock: -> { Process.clock_gettime(Process::CLOCK_MONOTONIC) })
      @organization = organization
      @token = token
      @max_bytes = max_bytes
      @connection_factory = connection_factory || method(:connection)
      @clock = clock
    end

    # The Slack file (its entry in the export) as a stored blob, uploaded by
    # +user+. Raises Failed with the reason when it can't be copied.
    def copy(file, user:)
      name = filename(file)
      content_type = file["mimetype"].presence || Marcel::MimeType.for(name: name)
      declared = Integer(file["size"], exception: false)
      raise Failed, :too_large if declared && declared > @max_bytes
      if declared && UploadPolicy.can_upload?(organization: @organization, user: user, byte_size: declared,
                                              content_type: content_type, kind: :slack_import).denied?
        raise Failed, :refused
      end

      download(file) do |tempfile|
        upload = ActionDispatch::Http::UploadedFile.new(tempfile: tempfile, filename: name, type: content_type)
        OrganizationFileUpload.call(file: upload, organization: @organization, user: user, kind: :slack_import,
                                    metadata: { SLACK_ID_KEY => file["id"].to_s })
      end
    rescue OrganizationFileUpload::TooLarge
      raise Failed, :too_large
    rescue UploadPolicy::Denied
      raise Failed, :refused
    end

    private

    def filename(file)
      (file["name"].presence || file["title"].presence || "file").to_s.squish
    end

    def download(file)
      uri = [ file["url_private_download"], file["url_private"] ].filter_map { |url| https_uri(url) }.first
      raise Failed, :no_link unless uri

      deadline = @clock.call + TOTAL_TIMEOUT
      Tempfile.create([ "slack-file", File.extname(filename(file)) ], binmode: true) do |tempfile|
        fetch(uri, tempfile, deadline, html_expected: file["mimetype"].to_s.start_with?("text/html"))
        tempfile.flush
        tempfile.rewind
        yield tempfile
      end
    rescue Net::OpenTimeout, Net::ReadTimeout, Net::WriteTimeout, Timeout::Error
      raise Failed, :timed_out
    rescue Failed
      raise
    rescue IOError, SystemCallError, SocketError, OpenSSL::SSL::SSLError, Net::HTTPBadResponse, Net::ProtocolError
      raise Failed, :failed
    end

    def fetch(uri, tempfile, deadline, html_expected:, redirects: 0)
      location = nil
      @connection_factory.call(uri).start do |http|
        http.request(request_for(uri)) do |response|
          case response.code.to_i
          when 200
            # Slack answers a link it won't serve with its sign-in page
            if !html_expected && response["Content-Type"].to_s.start_with?("text/html")
              raise Failed, :no_access
            end

            stream(response, tempfile, deadline)
          when 301, 302, 303, 307, 308
            location = response["Location"].presence
          when 401, 403 then raise Failed, :no_access
          when 404, 410 then raise Failed, :not_found
          else raise Failed, :failed
          end
        end
      end
      return unless location

      raise Failed, :failed if redirects >= MAX_REDIRECTS

      target = https_uri(URI.join(uri.to_s, location).to_s)
      raise Failed, :failed unless target

      fetch(target, tempfile, deadline, html_expected: html_expected, redirects: redirects + 1)
    rescue URI::Error
      raise Failed, :failed
    end

    def stream(response, tempfile, deadline)
      written = 0
      response.read_body do |chunk|
        written += chunk.bytesize
        raise Failed, :too_large if written > @max_bytes
        raise Failed, :timed_out if @clock.call > deadline

        tempfile.write(chunk)
      end
    end

    # The token only when the link carries none of its own, and only to Slack
    def request_for(uri)
      request = Net::HTTP::Get.new(uri)
      query = URI.decode_www_form(uri.query.to_s).to_h
      if @token && query["t"].blank? && uri.host.to_s.match?(SLACK_HOST)
        request["Authorization"] = "Bearer #{@token}"
      end
      request
    end

    def https_uri(url)
      uri = URI.parse(url.to_s)
      uri if uri.is_a?(URI::HTTPS) && uri.host.present?
    rescue URI::Error
      nil
    end

    def connection(uri)
      Net::HTTP.new(uri.host, uri.port).tap do |http|
        http.use_ssl = true
        http.open_timeout = OPEN_TIMEOUT
        http.read_timeout = READ_TIMEOUT
        http.write_timeout = READ_TIMEOUT
      end
    end
  end
end
