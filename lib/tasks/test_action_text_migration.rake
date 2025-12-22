namespace :action_text do
  desc "Test the action text URL migration logic (dry run)"
  task test_url_migration: :environment do
    puts "=" * 80
    puts "Testing Action Text URL Migration Logic (DRY RUN)"
    puts "=" * 80
    puts

    cdn_host = Rails.application.credentials.dig(:asset_cookie, :cdn_host)

    if cdn_host.blank?
      puts "⚠️  WARNING: asset_cookie.cdn_host not configured."
      puts "   Using placeholder: assets.example.com"
      cdn_host = "assets.example.com"
    else
      puts "✅ CDN Host: #{cdn_host}"
    end
    puts

    # Test regex pattern with sample URLs
    old_url_pattern = %r{
      (url|href)="https://[^/]+\.r2\.cloudflarestorage\.com/
      (?:[^-/]+-)?(organizations|users)/
      (\d+)/
      files/
      ([^?"]+)
      (?:\?[^"]*)?
      "
    }x

    puts "Testing regex pattern against sample URLs:"
    puts "-" * 80

    test_cases = [
      {
        name: "Organization file with query params",
        input: 'url="https://f9d2fd155e3d5fe8a1f1947e0bcf369f.r2.cloudflarestorage.com/dev-organizations/1/files/aPcnVHT1qwCs0v2lJaE2PezLeOAY.json?X-Amz-Algorithm=AWS4-HMAC-SHA256&amp;X-Amz-Credential=f1dfa22c8b65a2a1f95781ae52708f92%2F20251213%2Fauto%2Fs3%2Faws4_request&amp;X-Amz-Date=20251213T012941Z&amp;X-Amz-Expires=3600&amp;X-Amz-SignedHeaders=host&amp;X-Amz-Signature=a4266752623ca6d8815b173b5a534ecddf23bf7c78fa7c8c5237a64a5d2f798c"',
        expected: 'url="https://' + cdn_host + '/organizations/1/files/aPcnVHT1qwCs0v2lJaE2PezLeOAY.json"'
      },
      {
        name: "User file with href attribute",
        input: 'href="https://abc123.r2.cloudflarestorage.com/prod-users/42/files/photo.jpg?X-Amz-Algorithm=AWS4-HMAC-SHA256"',
        expected: 'href="https://' + cdn_host + '/users/42/files/photo.jpg"'
      },
      {
        name: "Organization file without env prefix",
        input: 'url="https://xyz.r2.cloudflarestorage.com/organizations/5/files/document.pdf"',
        expected: 'url="https://' + cdn_host + '/organizations/5/files/document.pdf"'
      },
      {
        name: "Full HTML with action-text-attachment",
        input: '<div><action-text-attachment content-type="application/json" url="https://f9d2fd155e3d5fe8a1f1947e0bcf369f.r2.cloudflarestorage.com/dev-organizations/1/files/aPcnVHT1qwCs0v2lJaE2PezLeOAY.json?X-Amz-Algorithm=AWS4-HMAC-SHA256" filename="bananinator-d78899a29a66.json" filesize="2347"></action-text-attachment></div>',
        expected: '<div><action-text-attachment content-type="application/json" url="https://' + cdn_host + '/organizations/1/files/aPcnVHT1qwCs0v2lJaE2PezLeOAY.json" filename="bananinator-d78899a29a66.json" filesize="2347"></action-text-attachment></div>'
      }
    ]

    test_cases.each_with_index do |test_case, index|
      puts "\n#{index + 1}. #{test_case[:name]}"
      puts "   Input:    #{test_case[:input][0..100]}#{test_case[:input].length > 100 ? '...' : ''}"

      result = test_case[:input].gsub(old_url_pattern) do |match|
        attr_name = $1
        resource_type = $2
        resource_id = $3
        filename = $4

        new_url = "https://#{cdn_host}/#{resource_type}/#{resource_id}/files/#{filename}"
        "#{attr_name}=\"#{new_url}\""
      end

      if result == test_case[:expected]
        puts "   ✅ PASS"
      else
        puts "   ❌ FAIL"
        puts "   Expected: #{test_case[:expected][0..100]}#{test_case[:expected].length > 100 ? '...' : ''}"
        puts "   Got:      #{result[0..100]}#{result.length > 100 ? '...' : ''}"
      end
    end

    puts
    puts "=" * 80
    puts "Testing against actual database records (DRY RUN - no changes will be made)"
    puts "=" * 80
    puts

    # Count records that would be affected
    matching_records = ActionText::RichText.where("body LIKE ?", "%r2.cloudflarestorage.com%")
    total_count = matching_records.count

    if total_count == 0
      puts "✅ No records found with old R2 URLs. Nothing to migrate."
      next
    end

    puts "Found #{total_count} record(s) with old R2 URLs"
    puts

    updated_count = 0
    sample_count = 0
    max_samples = 5

    matching_records.find_each do |rich_text|
      body_string = rich_text.read_attribute_before_type_cast(:body)
      next if body_string.nil?

      body_string = body_string.to_s
      original_body = body_string.dup

      # Apply the same transformation as the migration
      body_string = body_string.gsub(old_url_pattern) do |match|
        attr_name = $1
        resource_type = $2
        resource_id = $3
        filename = $4

        new_url = "https://#{cdn_host}/#{resource_type}/#{resource_id}/files/#{filename}"
        "#{attr_name}=\"#{new_url}\""
      end

      if body_string != original_body
        updated_count += 1

        # Show sample transformations
        if sample_count < max_samples
          puts "Sample #{sample_count + 1}:"
          puts "  Record ID: #{rich_text.id}"
          puts "  Record Type: #{rich_text.record_type} ##{rich_text.record_id}"

          # Extract and show URLs that would be changed
          # Use a simpler approach: find all matches and show them
          url_matches = []
          position = 0
          while (match = original_body.match(old_url_pattern, position))
            attr_name = $1
            resource_type = $2
            resource_id = $3
            filename = $4
            old_url_attr = match[0]
            new_url = "https://#{cdn_host}/#{resource_type}/#{resource_id}/files/#{filename}"
            url_matches << { attr: attr_name, old: old_url_attr, new: new_url }
            position = match.end(0)
          end

          url_matches.each do |url_info|
            puts "  #{url_info[:attr]}:"
            puts "    OLD: #{url_info[:old][0..100]}#{url_info[:old].length > 100 ? '...' : ''}"
            puts "    NEW: #{url_info[:new]}"
          end
          puts
          sample_count += 1
        end
      end
    end

    puts "=" * 80
    puts "Summary:"
    puts "  Total records with old URLs: #{total_count}"
    puts "  Records that would be updated: #{updated_count}"
    puts "  Records that would remain unchanged: #{total_count - updated_count}"
    puts
    puts "✅ Dry run complete. No database changes were made."
    puts "   To apply these changes, run: bin/rails db:migrate"
    puts "=" * 80
  end
end
