export default {
  adapter: 'html-json',
  opcoes: {
    paginas: [{ copy: 'copy.json', html: 'index.html' }],
    build: ['build.mjs'],
    css: 'styles.css',
    lint: false,
  },
};
