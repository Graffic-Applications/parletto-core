require "zip"

class SlackImport
  # Opens what the operator passed, the zip Slack downloads or the folder it
  # unzips to, and yields the folder that holds users.json and channels.json.
  # Everything it rejects is rejected before the import writes anything: a
  # file that is not a zip or is damaged, entries that would land outside the
  # extraction folder, more than max_bytes once unzipped, and exports from
  # other apps. A zip is unzipped into a temporary folder that is removed
  # afterwards, whatever happens.
  class Archive
    # Uncompressed, counted on the bytes actually read rather than on what the
    # zip claims. SLACK_IMPORT_MAX_MB raises it; a folder has no limit.
    DEFAULT_MAX_BYTES = 2.gigabytes
    MAX_ENTRIES = 1_000_000
    # Files a Mac or Windows adds when zipping a folder again
    IGNORED = %r{(\A|/)(__MACOSX/|\.DS_Store\z|Thumbs\.db\z)}
    ZIP_MAGIC = [ "PK\x03\x04".b, "PK\x05\x06".b ].freeze

    def self.max_bytes
      ENV["SLACK_IMPORT_MAX_MB"].presence&.to_i&.megabytes || DEFAULT_MAX_BYTES
    end

    def self.open(path, max_bytes: self.max_bytes, &block)
      new(Pathname.new(path.to_s), max_bytes).open(&block)
    end

    def initialize(path, max_bytes)
      @path = path
      @max_bytes = max_bytes
    end

    def open
      return yield export_root(@path) if @path.directory?

      raise Error, "#{@path} does not exist. Pass the Slack export zip, or the folder it unzips to." unless @path.exist?
      raise Error, "#{@path} is not a zip file. Pass the zip Slack downloaded, or the folder it unzips to." unless zip?

      Dir.mktmpdir("slack-import") do |dir|
        extract(Pathname.new(dir))
        yield export_root(Pathname.new(dir))
      end
    end

    private

    def zip?
      ZIP_MAGIC.include?(@path.open("rb") { |file| file.read(4) })
    end

    def damaged
      Error.new("#{@path} is damaged or incomplete, perhaps a download that did not finish. Download the export from Slack again.")
    end

    def extract(dir)
      Zip::File.open(@path.to_s) do |zip|
        entries = zip.entries.reject { |entry| entry.name.match?(IGNORED) }
        check_entries(entries)
        written = 0
        entries.each do |entry|
          target = dir.join(entry.name)
          if entry.directory?
            target.mkpath
            next
          end

          target.dirname.mkpath
          target.open("wb") do |out|
            entry.get_input_stream do |input|
              while (chunk = input.read(64.kilobytes))
                written += chunk.bytesize
                raise too_big if written > @max_bytes

                out.write(chunk)
              end
            end
          end
        end
      end
    rescue Zip::EntrySizeError
      # An entry holds more than its header claims
      raise too_big
    rescue Zip::EntryNameError
      # rubyzip refuses absolute names itself
      raise outside(nil)
    rescue Zip::Error, Zlib::Error, EOFError
      raise damaged
    end

    # The names and sizes in the zip's directory, before anything is written
    def check_entries(entries)
      raise Error, "#{@path} is empty." if entries.empty?
      raise Error, "#{@path} holds more than #{MAX_ENTRIES} files, more than any Slack export." if entries.size > MAX_ENTRIES

      unsafe = entries.find { |entry| !safe_name?(entry.name) || entry.symlink? }
      raise outside(unsafe.name) if unsafe
      raise too_big if entries.sum(&:size) > @max_bytes
    end

    def outside(name)
      Error.new("#{@path} is not a Slack export: it holds #{name ? name.inspect : "a file"}, which would be written " \
                "outside the folder it is unzipped to. Nothing was imported.")
    end

    def safe_name?(name)
      return false if name.empty? || name.include?("\\") || name.include?("\0")
      return false if name.start_with?("/") || name.match?(/\A[A-Za-z]:/)

      name.split("/").none?("..")
    end

    def too_big
      Error.new("#{@path} is more than #{@max_bytes / 1.megabyte} MB once unzipped, more than the import takes. " \
                "Unzip it yourself and pass the folder, or set SLACK_IMPORT_MAX_MB higher.")
    end

    # The folder with users.json and channels.json: the top, or the one folder
    # a zip made of the export folder puts everything in
    def export_root(dir)
      return dir if dir.join("channels.json").file? || dir.join("users.json").file?

      children = dir.children.reject { |child| child.basename.to_s.match?(IGNORED) || child.basename.to_s.start_with?(".") }
      if children.one? && children.first.directory?
        nested = children.first
        return nested if nested.join("channels.json").file? || nested.join("users.json").file?
      end

      if (other = other_app(dir))
        raise Error, "#{@path} looks like a #{other} export, not a Slack one. Parletto imports Slack workspace exports only."
      end
      raise Error, "#{@path} is not a Slack export: it has no users.json or channels.json. " \
                   "Pass the zip from Slack's Import/Export Data page, or the folder it unzips to."
    end

    def other_app(dir)
      files = dir.glob("{*,*/*}")
      names = files.map { |file| file.basename.to_s }
      if names.any? { |name| name.end_with?(".jsonl") }
        "Mattermost"
      elsif dir.glob("{,*/}messages/index.json").any? || dir.glob("{,*/}servers/index.json").any? ||
            files.any? { |file| file.extname == ".json" && file.file? && file.size < 10.megabytes && file.read(512).to_s.include?('"guild"') }
        "Discord"
      end
    end
  end
end
