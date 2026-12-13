// Minimal DOM for the well-formed CII and UBL fixtures in review.js. Browsers use their XML parser.
module.exports=class FixtureDOMParser {
  parseFromString(xml){
    const stack=[{children:[]}];
    for(const token of xml.match(/<[^>]+>|[^<]+/g)||[]){
      const parent=stack.at(-1);
      if(token.startsWith('</')) stack.pop();
      else if(token.startsWith('<')){
        const name=token.match(/^<([\w:]+)/)[1];
        const node={localName:name.split(':').pop(),children:[],textContent:'',getAttribute:()=>null};
        parent.children.push(node);
        if(!token.endsWith('/>')) stack.push(node);
      }else parent.textContent+=token.replaceAll('&amp;','&');
    }
    return {documentElement:stack[0].children[0],getElementsByTagNameNS:()=>[]};
  }
};
