namespace :r2 do
  desc "Configure CORS on R2 buckets for audio/video playback"
  task :configure_cors do
    require "aws-sdk-s3"

    # Get R2 credentials from Rails credentials
    r2_config = Rails.application.credentials.dig(:r2)
    unless r2_config
      puts "❌ R2 credentials not found. Run: bin/rails credentials:edit"
      exit 1
    end

    bucket_name = r2_config[:bucket]
    endpoint = r2_config[:endpoint]
    access_key_id = r2_config[:access_key_id]
    secret_access_key = r2_config[:secret_access_key]

    # Get allowed origins from environment or credentials
    # Default to dev.parletto.com and parletto.com
    allowed_origins = ENV["R2_CORS_ORIGINS"]&.split(",") ||
                      Rails.application.credentials.dig(:r2, :cors_origins) ||
                      [ "https://dev.parletto.com", "https://parletto.com" ]

    puts "Configuring CORS for bucket: #{bucket_name}"
    puts "Allowed origins: #{allowed_origins.join(', ')}"

    # Create S3 client for R2
    s3_client = Aws::S3::Client.new(
      access_key_id: access_key_id,
      secret_access_key: secret_access_key,
      region: "auto",
      endpoint: endpoint,
      force_path_style: true
    )

    # CORS configuration
    cors_config = {
      cors_rules: [
        {
          allowed_origins: allowed_origins,
          allowed_methods: [ "GET", "HEAD" ],
          allowed_headers: [ "*" ],
          expose_headers: [ "ETag", "Content-Length", "Content-Type" ],
          max_age_seconds: 3600
        }
      ]
    }

    begin
      s3_client.put_bucket_cors(
        bucket: bucket_name,
        cors_configuration: cors_config
      )
      puts "✅ CORS configured successfully for bucket: #{bucket_name}"
    rescue Aws::S3::Errors::ServiceError => e
      puts "❌ Failed to configure CORS: #{e.message}"
      exit 1
    end

    # Also configure CORS for user photos bucket if it exists
    r2_user_photos_config = Rails.application.credentials.dig(:r2_user_photos)
    if r2_user_photos_config && r2_user_photos_config[:bucket]
      user_bucket_name = r2_user_photos_config[:bucket]
      user_access_key_id = r2_user_photos_config[:access_key_id] || access_key_id
      user_secret_access_key = r2_user_photos_config[:secret_access_key] || secret_access_key

      user_s3_client = Aws::S3::Client.new(
        access_key_id: user_access_key_id,
        secret_access_key: user_secret_access_key,
        region: "auto",
        endpoint: endpoint,
        force_path_style: true
      )

      begin
        user_s3_client.put_bucket_cors(
          bucket: user_bucket_name,
          cors_configuration: cors_config
        )
        puts "✅ CORS configured successfully for bucket: #{user_bucket_name}"
      rescue Aws::S3::Errors::ServiceError => e
        puts "⚠️  Failed to configure CORS for user photos bucket: #{e.message}"
      end
    end
  end

  desc "Show current CORS configuration for R2 buckets"
  task :show_cors do
    require "aws-sdk-s3"

    r2_config = Rails.application.credentials.dig(:r2)
    unless r2_config
      puts "❌ R2 credentials not found"
      exit 1
    end

    bucket_name = r2_config[:bucket]
    endpoint = r2_config[:endpoint]
    access_key_id = r2_config[:access_key_id]
    secret_access_key = r2_config[:secret_access_key]

    s3_client = Aws::S3::Client.new(
      access_key_id: access_key_id,
      secret_access_key: secret_access_key,
      region: "auto",
      endpoint: endpoint,
      force_path_style: true
    )

    begin
      cors = s3_client.get_bucket_cors(bucket: bucket_name)
      puts "Current CORS configuration for #{bucket_name}:"
      require "json"
      puts JSON.pretty_generate(cors.cors_configuration.to_h)
    rescue Aws::S3::Errors::NoSuchCORSConfiguration
      puts "❌ No CORS configuration found for bucket: #{bucket_name}"
    rescue Aws::S3::Errors::ServiceError => e
      puts "❌ Failed to get CORS configuration: #{e.message}"
      exit 1
    end
  end
end
