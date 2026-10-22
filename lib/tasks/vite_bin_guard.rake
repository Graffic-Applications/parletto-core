# Fail fast when the Vite JS binary is missing (PCORE-65).
#
# vite_ruby only uses config/vite.json "viteBinPath" when that file exists.
# Otherwise it falls back to `npx vite`, and when node_modules has no vite,
# npx resolves `vite` on PATH: the vite_ruby gem's own binstub. That binstub
# calls `npx vite` again and the build recurses until it runs out of memory.
namespace :vite do
  desc "Abort unless the Vite binary from node_modules is installed"
  task :verify_bin do
    root = ViteRuby.config.root
    bin_path = File.expand_path(ViteRuby.config.vite_bin_path || "node_modules/.bin/vite", root)

    unless File.file?(bin_path) && File.executable?(bin_path)
      abort <<~MSG
        Vite binary not found at #{bin_path}.
        Run `npm ci` in #{root} before building assets. Refusing to fall back to
        `npx vite`, which can resolve to the vite_ruby binstub and recurse forever.
      MSG
    end
  end
end

%w[vite:build vite:build_ssr vite:build_all].each do |name|
  Rake::Task[name].enhance([ "vite:verify_bin" ]) if Rake::Task.task_defined?(name)
end
