// Aplica o tema e o movimento salvos antes do primeiro desenho (evita piscar).
(function(){try{var t=localStorage.getItem("pn-console-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t;var p=JSON.parse(localStorage.getItem("pn-console-prefs")||"{}");if(p&&p.motion==="reduced")document.documentElement.classList.add("reduce")}catch(e){}})();
