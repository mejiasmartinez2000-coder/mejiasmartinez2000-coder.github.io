"use strict";

(() => {
  const clave = "practica-web.mi-mochila.v1";
  const buscar = id => document.getElementById(id);
  const nombre = buscar("nombre");
  const categoria = buscar("categoria");
  const lista = buscar("lista");
  const aviso = buscar("aviso");
  let articulos = [];
  let editando = null;
  let disponible = true;

  // Conservamos los datos originales si el navegador no puede leer la lista.
  try {
    const guardados = JSON.parse(localStorage.getItem(clave) ?? "[]");
    if (!Array.isArray(guardados) || !guardados.every(a => a && typeof a.id === "string" &&
        typeof a.nombre === "string" && typeof a.categoria === "string" && typeof a.hecho === "boolean")) {
      throw new Error("Formato de lista desconocido");
    }
    articulos = guardados;
  } catch {
    disponible = false;
    aviso.textContent = "No se pudo leer la lista. Revisa el almacenamiento de este navegador.";
    buscar("guardar").disabled = true;
  }

  function guardar(cambios) {
    if (!disponible) return false;
    try {
      localStorage.setItem(clave, JSON.stringify(cambios));
      articulos = cambios;
      mostrar();
      return true;
    } catch {
      aviso.textContent = "No se pudo guardar. Comprueba el espacio y los permisos del navegador.";
      mostrar();
      return false;
    }
  }

  function terminarEdicion() {
    editando = null;
    buscar("form").reset();
    buscar("form-title").textContent = "Añadir material";
    buscar("guardar").textContent = "Añadir a mi lista";
    buscar("cancelar").hidden = true;
    buscar("error").textContent = "";
    nombre.removeAttribute("aria-invalid");
    nombre.focus();
  }

  function mostrar() {
    lista.replaceChildren();
    const preparados = articulos.filter(a => a.hecho).length;
    buscar("cuenta").textContent = preparados + " de " + articulos.length + " preparados · Pendientes: " + (articulos.length - preparados);
    buscar("progreso").max = articulos.length || 1;
    buscar("progreso").value = preparados;
    buscar("vacio").hidden = articulos.length > 0;
    for (const a of articulos) {
      const fila = buscar("fila").content.firstElementChild.cloneNode(true);
      fila.querySelector("strong").textContent = a.nombre;
      fila.querySelector("small").textContent = a.categoria;
      const marca = fila.querySelector("input");
      marca.checked = a.hecho;
      marca.setAttribute("aria-label", "Preparado: " + a.nombre);
      marca.addEventListener("change", () => {
        if (guardar(articulos.map(x => x.id === a.id ? {...x, hecho: marca.checked} : x))) {
          aviso.textContent = a.nombre + (marca.checked ? " preparado." : " pendiente.");
          lista.querySelectorAll("input")[articulos.findIndex(x => x.id === a.id)].focus();
        }
      });
      const editar = fila.querySelector(".edit");
      editar.setAttribute("aria-label", "Editar " + a.nombre);
      editar.addEventListener("click", () => {
        terminarEdicion();
        editando = a.id;
        nombre.value = a.nombre;
        categoria.value = a.categoria;
        buscar("form-title").textContent = "Editar material";
        buscar("guardar").textContent = "Guardar cambios";
        buscar("cancelar").hidden = false;
        nombre.select();
      });
      const borrar = fila.querySelector(".remove");
      borrar.setAttribute("aria-label", "Borrar " + a.nombre);
      borrar.addEventListener("click", () => {
        if (guardar(articulos.filter(x => x.id !== a.id))) {
          if (editando === a.id) terminarEdicion();
          aviso.textContent = "Se ha borrado «" + a.nombre + "».";
          nombre.focus();
        }
      });
      lista.append(fila);
    }
  }

  buscar("form").addEventListener("submit", event => {
    event.preventDefault();
    const texto = nombre.value.trim();
    if (!texto) {
      buscar("error").textContent = "Escribe un nombre que contenga algo más que espacios.";
      nombre.setAttribute("aria-invalid", "true");
      nombre.focus();
      return;
    }
    const campos = {nombre: texto, categoria: categoria.value};
    const cambios = editando === null
      ? [...articulos, {id: crypto.randomUUID(), ...campos, hecho: false}]
      : articulos.map(a => a.id === editando ? {...a, ...campos} : a);
    if (guardar(cambios)) {
      aviso.textContent = editando === null ? "Artículo añadido." : "Cambios guardados.";
      terminarEdicion();
    }
  });
  nombre.addEventListener("input", () => {
    if (nombre.value.trim()) {
      buscar("error").textContent = "";
      nombre.removeAttribute("aria-invalid");
    }
  });
  buscar("cancelar").addEventListener("click", terminarEdicion);
  mostrar();
})();
