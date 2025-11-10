# Propshaft configuration
# Ensure that app/assets/builds is included in the asset load path.
# This is where Tailwind CSS Rails outputs the compiled CSS.
# Propshaft should automatically include app/assets and subdirectories,
# but we explicitly add the builds directory to ensure it's recognized.

Rails.application.config.assets.paths << Rails.root.join("app", "assets", "builds")
